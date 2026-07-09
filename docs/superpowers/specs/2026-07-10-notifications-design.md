# In-app Notifications (v1) — design

Status: approved 2026-07-10. Scope deliberately tight; see "Deferred" for what v1 excludes.

## Goal

Persisted, per-recipient in-app notifications generated from domain events, surfaced as a bell +
inbox in the web app. v1 has exactly **one** trigger — a grade being published — and delivers via a
persisted inbox (REST). Realtime push is a later phase.

## Why these choices

- **System notifications only** (no staff broadcasts): the affected student is the sole recipient.
- **Persisted inbox, not realtime**: grade-publish happens while the student is usually offline; the
  notification must survive to next login. Realtime Socket.IO push (and the WS-auth + origin
  allowlist the `EventsGateway` stub demands) is a clean follow-up, not v1.
- **Thin in-process event bus** (`DomainEventBus` over Node's stdlib `EventEmitter`): CLAUDE.md §1
  allows "domain events (`@nestjs/event-emitter` or a thin wrapper)". A wrapper needs no new
  dependency and is enough for one producer/one consumer. Producers never import the notifications
  module — they emit a typed event; the notifications module subscribes.

## Components

### 1. Core event bus — `apps/api/src/events/`

`DomainEventBus` (global provider): wraps one `EventEmitter`. `emit<K>(name, payload)` is
fire-and-forget; `on<K>(name, handler)` registers a handler wrapped in try/catch+log so a failing
subscriber can **never** propagate into the publisher. Typed by `DomainEventMap` in `@ums/shared`.
Provided + exported by a `@Global() EventsModule`; the existing `events.gateway.ts` ping stub is
untouched.

### 2. Producer — `grading`

`GradingService` injects the bus as **`@Optional()`** (mirrors the existing `PREREQUISITE_PORT`
pattern — grading still boots/tests standalone; `null` bus → no emit). `publishSection`:

1. reads the section's `submitted` grades (they carry `studentId` + denormalized
   `courseCode`/`courseTitle`/`termName`),
2. flips them to published (`markSectionPublished`, returns count),
3. emits `grade.published` **only when count > 0** with `{ sectionId, courseCode, courseTitle,
termName, studentIds }`.

The `count > 0` guard makes concurrent double-publish safe: the loser flips 0 and does not emit, so
no duplicate notifications. (Rare best-effort edges — a grade submitted mid-publish — are accepted;
notifications are not a ledger.)

### 3. Consumer — `notifications` module — `apps/api/src/notifications/`

- **Schema** `Notification { personId (recipient), type, title, body, link?, readAt: Date|null }` +
  base fields. Indexes: `{tenantId, personId, createdAt}` (list), `{tenantId, personId, readAt}`
  (unread count). Keyed on **personId** — consistent with existing self-scope reads
  (`RequestContext.personId`), and a grade recipient (Student) always has a `personId`.
- **Service** subscribes to `grade.published` in `onModuleInit`. Resolves `studentId → personId` via
  a new lean `StudentService.personIdsByIds` batch (one `$in` query), then stores one notification
  per student with rendered English text (a notification is a historical record; text is snapshotted
  at creation — i18n deferred with the rest of the web). Best-effort; failures log, never rethrow.
- **Repository** (`BaseRepository`): `createMany`, `listForPerson` (paginated), `unreadCount`,
  `markRead(id, personId)` (self-guarded), `markAllRead(personId)`.

### 4. REST — all `@RequirePermissions('notification.read')`, self-scoped to `ctx.personId`

- `GET /notifications/me` — paginated, newest first
- `GET /notifications/me/unread-count` → `{ count }`
- `POST /notifications/me/:id/read` — foreign/unknown id → **404** (don't leak existence)
- `POST /notifications/me/read-all`

`notification.read` is added to `@ums/shared` PERMISSIONS and granted to every human/login role — it
only ever exposes the caller's _own_ inbox, so a broad grant carries no data-exposure risk. Mutations
are audited by the existing global interceptor.

### 5. Web — `apps/web`

Bell + unread-count badge in `AppShell` (fetched server-side with the user's token). A
`/notifications` page lists the inbox (unread highlighted). Mark-read / mark-all-read via **Next
server actions** — the first web mutation in the repo; reads the token via `getServerContext`, POSTs
to the API. No client socket work.

## Dependency direction (acyclic)

`events` (global infra, below all) ← `grading` emits; `events` ← `notifications` subscribes;
`notifications` → `students` (personId resolution). Nothing imports `notifications`. No cycle.

## Testing

- **Producer** (`grading.service.spec.ts`): a recording bus asserts `publishSection` emits
  `grade.published` with the right payload; a re-publish emits nothing (count-guard).
- **Consumer** (`notifications.service.spec.ts`, new): real bus + notifications + students on
  `mongodb-memory-server`; emitting `grade.published` creates one notification per student for the
  correct `personId`; self-scoped list (each person sees only theirs); `unread-count`; `markRead`
  (foreign id → 404); `markAllRead`.
- Shared: `notificationViewSchema` / event-payload contract.
- No concurrency test — notifications are not a scarce resource.

## Deferred (YAGNI — do not build in v1)

Realtime Socket.IO push + WS JWT auth + origin allowlist; staff broadcasts/announcements;
invoice/payment/enrollment triggers; notification preferences, email/SMS channels, digests/grouping;
notification-text i18n (English now, consistent with the rest of the web).

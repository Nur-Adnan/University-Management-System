# CLAUDE.md — UMS engineering contract

This is the living memory and conventions document for the University Management System. Every
prompt, PR, and module is held to it. When a convention changes, update this file **in the same PR**.

Read the master plan for the _why_ and the phased roadmap. This file is the _how_.

---

## 1. Architecture: modular monolith

One NestJS app (`apps/api`) composed of strongly-bounded **feature modules**, one per bounded
context. One Next.js app (`apps/web`). Shared contracts in `packages/shared`.

- **Modules own their collections.** A module never reads another module's collections directly.
  Cross-module interaction happens **only** through that module's service interface or via **domain
  events** (`@nestjs/event-emitter` or a thin wrapper). This boundary is what lets a module be
  extracted into its own service later with minimal blast radius — design for that seam, don't pay
  for it now.
- **Why monolith, not microservices:** a solo/small team building an ERP should pay the domain
  cost, not the distributed-systems tax. The hard part is the domain, not the topology.
- **Real-time:** app-level realtime (in-app notifications, presence, live counts) → NestJS Socket.IO
  gateways. Agora is **only** for audio/video RTC (live classes, viva). Never pipe app events
  through Agora; never do video over plain WebSockets.

## 2. Identity & authorization

Two identity stores, kept coherent (see master plan §2.3):

1. **Supabase Auth (GoTrue)** is the source of truth for **credentials** and issues the JWT. The
   Supabase user `sub` (UUID) is the stable cross-system key.
2. **MongoDB `User`** (`{ supabaseId, email, roles[], primaryCampusId, personId?, status }`) is the
   source of truth for **domain identity** — roles, campus, profile links.

**Request flow (implement exactly this):** verify the Supabase JWT (signature against project
JWKS/secret, check `exp`/`aud`) → extract `sub` → load (or just-in-time provision) the Mongo `User`
→ build a typed `RequestContext { userId, supabaseId, roles, campusId, abilities }` and attach it to
the request.

**Authorization is domain logic in NestJS, never in Supabase.** RLS is inert here (domain data isn't
in Postgres). Use **CASL** for abilities. Treat Supabase purely as an IdP. _(Optional hot-path
optimization: embed `role`/`campusId` as JWT claims via a Supabase custom-access-token hook, but keep
Mongo authoritative and treat the claim as a possibly-stale cache.)_

> **STOP and ask** before any design that would place authorization logic in Supabase. It must not.

## 3. RBAC + ABAC

Roles + fine-grained permissions + a scope (ABAC) dimension. Pure RBAC is not enough — a faculty
member grades _their own_ sections; a department head sees _their own_ department; a registrar sees a
campus.

- **Roles** (seeded, but data not hardcoded enums forever — `ROLES` in `@ums/shared`): SuperAdmin,
  Admin, Registrar, FinanceOfficer, HR, DepartmentHead, Faculty, Advisor, Librarian, HostelWarden,
  TransportOfficer, Student, Parent, Applicant, Alumni, Security.
- **Permissions** are fine-grained strings: `course.register`, `grade.submit`, `grade.publish`,
  `invoice.create`, `student.read`, `transcript.generate`, … A role maps to a permission set.
- **Scope checks** (ownership / department / campus) are expressed as CASL abilities, e.g. "can
  `grade.submit` on a Section where `facultyId = user`".
- **Enforcement:** a global `PermissionsGuard` (route-level permission) + per-resource ability checks
  in services for scope. **Default-deny.**

## 4. Persistence conventions (Mongo)

- **Base fields on every document:** `tenantId`, `campusId?`, `createdAt`, `updatedAt`, `createdBy`,
  `deletedAt?` (soft delete), `version` (optimistic concurrency).
- **Single-tenant, multi-campus** for v1, but `tenantId` is on the base schema from day one (always
  one value now) so going multi-tenant later is config, not a migration.
- **Transactions:** wrap any invariant that spans documents in a multi-document transaction (Mongo
  runs as a replica set locally for exactly this). Registration, billing, and ledger postings are
  the canonical cases.
- **Append-only history:** academic and financial history is never retroactively mutated. You record
  what happened in a term and never edit a closed term's results; corrections are explicit, audited
  events (e.g. a reversing journal entry, not an edit).
- **Person ≠ Student ≠ Employee ≠ User.** Keep them separate, linked by id. The same human can be an
  applicant, then student, then alumni, and also an employee. Don't bake a role into `Person`.
- **Finance caveat:** Billing/Invoicing lives in Mongo. The **General Ledger** storage home
  (Postgres vs Mongo-with-strict-discipline) is a deliberate open decision — **STOP and ask** before
  building the GL. Broken ledgers are unforgivable; double-entry must be balanced + immutable +
  atomic.

## 5. Anatomy of a feature module

```
apps/api/src/<context>/
  <context>.module.ts        wires controller + service + providers, registers events
  <context>.controller.ts    REST endpoints, RBAC-guarded, thin (no domain logic)
  dto/                        request/response DTOs — validated via shared Zod schemas
  <context>.service.ts        domain logic + invariants (transactions live here)
  <context>.repository.ts     the only place that touches this context's collections
  schemas/                    Mongoose schemas (base fields + indexes)
  events/                     domain events this module emits / subscribes to
  *.spec.ts                   unit (domain rules) + integration (API/workflow) tests
```

Rules: controllers are thin; **all domain logic and invariants live in the service**; the repository
is the only thing that reads/writes this context's collections; DTOs are validated with shared Zod
schemas (define the contract once in `@ums/shared`, infer types, import on both sides — no drift).

### Worked mini-example (the shapes already in the repo)

- **Shared contract** (`packages/shared/src/pagination.ts`): `paginationQuerySchema` (Zod) +
  inferred `PaginationQuery` type + `PaginatedResult<T>`. Every list endpoint reuses these.
- **Env validation** (`apps/api/src/config/env.ts`): a Zod schema + `validateEnv` passed to
  `ConfigModule.forRoot({ validate })` — fail-fast at boot.
- **Contract-backed endpoint** (`apps/api/src/app.controller.ts`): `GET /health` returns the shared
  `HealthResponse` type; a test parses the response with `healthResponseSchema` so the API and the
  contract can't drift.

## 6. Shared contracts (`@ums/shared`)

Define every DTO and validation rule **once** as a Zod schema, derive the TS type with `z.infer`, and
import on both API and web. The error taxonomy (`AppError` + `ValidationError`/`NotFoundError`/…)
lives here too and is mapped to HTTP in the API. Provider-agnostic — no Nest/Next imports in shared.

## 7. Testing standards

- **Unit** tests for domain logic / rules (the invariants are the spec). For rule-heavy modules
  (registration, grading, billing, GL) **write the failing tests first**.
- **Integration** tests for module APIs and workflow transitions — Supertest + `mongodb-memory-server`
  **with a replica set** so transactions run.
- The bugs that matter: the **concurrency/overbooking** test (two registrations can't take the last
  seat) and the **balanced-ledger** test. Always include the concurrency test for any
  concurrency-sensitive invariant.
- Realistic coverage targets on the **domain layer**, not vanity 100%.
- Runner: **Vitest**. (Phase 0 tests are pure functions / manually-constructed classes — no Nest DI.
  When a module needs DI-booted integration tests, configure the SWC transform for Vitest then so
  decorator metadata is emitted; esbuild alone does not emit it.)

## 8. Security baseline (from day one)

- Validated env at boot (Zod, fail-fast). Secrets never in the repo — `.env` is gitignored; gitleaks
  runs pre-commit and in CI.
- All input validated via shared DTOs; reject unknown fields (`ValidationPipe` is `whitelist` +
  `forbidNonWhitelisted`).
- Rate limiting (`@nestjs/throttler`) on auth + sensitive endpoints; Helmet; strict CORS allowlist;
  HTTPS-only; secure cookies. _(Added with the auth module in Phase 1; CORS allowlist is already
  driven by `CORS_ORIGINS`.)_
- **Audit logging on every state change** (actor, action, resource, diff, ts, ip) — append-only,
  immutable. Non-negotiable for an institution.
- No secrets/PII in logs (structured logging with redaction). Field-level protection for sensitive
  PII (national ID, etc.).
- **Idempotency keys** on payment + any "create once" endpoint; verify payment webhooks by signature.
- **Supply chain:** pnpm `trustPolicy: no-downgrade` + `blockExoticSubdeps` + a release-age quarantine
  (`minimumReleaseAge`, with the deliberately-pinned current toolchain in `minimumReleaseAgeExclude`).
  CI third-party actions are pinned to commit SHAs. See `pnpm-workspace.yaml`.

## 9. PR discipline & Definition of Done

**One bounded context per PR.** Keep PRs small and reviewable; the module boundaries only hold if
enforced at PR granularity.

A module PR is **Done** only when **all** of these pass:

- [ ] Tests green — unit for every domain rule (positive + negative) + integration for the API; the
      concurrency test for any concurrency-sensitive invariant.
- [ ] RBAC enforced, **default-deny**; no unauthenticated mutating endpoints.
- [ ] All state changes write an audit record.
- [ ] Input validated via shared DTOs; unknown fields rejected.
- [ ] Pagination on every list endpoint; no unbounded lists.
- [ ] Indexes on every queried field.
- [ ] No secrets/PII in logs; `.env` clean; gitleaks passes.
- [ ] Interacts with other modules only via their service interfaces or domain events.
- [ ] Conventional commit messages; `CLAUDE.md` updated if any convention changed.

## 10. How to add a new module

1. Create `apps/api/src/<context>/` following §5. Add base fields + indexes to every schema.
2. Put the DTO/Zod contracts in `packages/shared/src/` and import them in the API (and web if the UI
   needs them). One source of truth.
3. Register new permission strings; wire the `PermissionsGuard` + scope checks. Default-deny.
4. Emit/subscribe to domain events for cross-module effects — never reach into another module's data.
5. Build the web screens in `apps/web` (HeroUI), RBAC-aware, responsive, with i18n keys (EN/BN) — no
   hardcoded user-facing strings.
6. Write the tests (rules first for rule-heavy modules). Use `mongodb-memory-server` with a replica
   set.
7. Satisfy the Definition of Done (§9). Update this file if a convention evolved.

> Reusable prompt: the master plan's **Module-Builder template (§7.6)** encodes all of this — fill
> the placeholders per module.

---

## Repo specifics (Phase 0)

- **Package manager:** pnpm 11 (pinned via `packageManager`). `corepack enable`.
- **Workspaces:** `apps/*`, `packages/*`. Internal deps use `workspace:*` and the `@ums/*` scope.
- **Task runner:** Turborepo. Root scripts (`dev`/`build`/`test`/`typecheck`) fan out via Turbo;
  `lint`/`format` run at the root directly. `build`/`typecheck`/`test` depend on `^build` so
  `@ums/shared` (a tsc-built CommonJS package) is compiled before its consumers.
- **TS configs** extend `packages/config/tsconfig/base.json`. API: `module`/`moduleResolution`
  `node16` + decorator metadata (node16 reads modern `exports`-map types like `@casl/ability`; it
  does **not** impose the `.js`-extension tax because the API emits CommonJS). Web: bundler
  resolution + JSX. Shared: CommonJS lib (node10 resolution) emitted to `dist`.
- **Lint:** one flat `eslint.config.mjs` at the root (`@eslint/js` + `typescript-eslint` recommended
  - Prettier). Framework-specific rules can be layered later.
- **Versions are pinned exactly** (no `^`). When bumping, update `minimumReleaseAgeExclude` if the new
  version is younger than the quarantine window, and verify the whole `pnpm build` still passes.
- **ESM-only deps from CommonJS:** `jose` is ESM-only; the API loads it via a dynamic
  `import('jose')` (typed structurally) rather than a static import. Do the same for other
  ESM-only libs consumed by the CommonJS API.
- **Nest build gotcha:** do not set `incremental: true` in the API tsconfig — combined with the Nest
  CLI's `deleteOutDir`, a stale `.tsbuildinfo` makes `tsc` re-emit only changed files and `dist`
  ends up missing `main.js`. Every API build is a full emit.

## Repo specifics (Phase 1 — Identity & Access)

- **IAM bounded context** lives in `apps/api/src/iam` (auth, RBAC, users) + `apps/api/src/audit`.
  Two global `APP_GUARD`s run in order: `AuthGuard` (verify Supabase JWT → JIT-provision the Mongo
  `User` → build `RequestContext`) then `PermissionsGuard` (`@RequirePermissions`, default-deny).
  `@Public()` skips auth (e.g. `/health`).
- **Token verification** (`SupabaseTokenService`): asymmetric JWKS preferred, HS256 secret fallback;
  fail-closed if no source is configured. Roles/permissions are authoritative in Mongo, never taken
  from the token.
- **Contracts** (`@ums/shared`): `PERMISSIONS` registry, `ROLE_PERMISSIONS` seed map,
  `permissionsForRoles`, and the `MeResponse` schema. The CASL `buildAbility` adds the ABAC scope
  layer (self-scoped roles act only on `ownerId === userId`).
- **Env:** `MONGODB_URI` is now required; `SUPABASE_URL`/`SUPABASE_JWKS_URL`/`SUPABASE_JWT_SECRET`
  (+ `SUPABASE_JWT_AUDIENCE`, `DEFAULT_USER_ROLES`) configure auth. Web needs
  `NEXT_PUBLIC_SUPABASE_URL`/`_ANON_KEY` (auth UI degrades gracefully without them).
- **DI tests:** Vitest + `unplugin-swc` (`.swcrc` enables `decoratorMetadata`; `esbuild`/`oxc`
  disabled in `vitest.config.ts`) so Nest DI and `@nestjs/mongoose` schemas work. Module/API
  integration tests use `mongodb-memory-server` with a single-node replica set.
- **Hardening in place (from a security review):** `helmet`, `@nestjs/throttler` (global, runs
  before the auth/DB work), and a global `AllExceptionsFilter` that sanitizes errors (no leaks) and
  audits authorization denials (403) + server errors (5xx). JWT verification pins audience, issuer
  (when `SUPABASE_URL` is set), requires `exp`, and pins the algorithm per key type.
- **Known deferred decisions (do NOT silently resolve):**
  - The CASL `ability` is built and attached to every `RequestContext` but **not yet enforced** by
    any guard — route-level `@RequirePermissions` is the only active authorization today. Wire a
    policies guard that consults `ability.can(...)` when the first record-scoped endpoint ships
    (Phase 2 registration / student-owns-record). Until then, do not assume row-level scoping.
  - `email` on `User` is indexed but **not unique** — two Supabase identities can share an email.
    **STOP and ask** for the dedup/link policy before building any email-based lookup or authz.
  - `@Public()` on any non-GET route is a red flag: it bypasses auth-context and the audit
    interceptor would log the action as `anonymous`. Avoid; if truly needed, audit explicitly.

## Repo specifics (Phase 2 — SIS spine)

The student-information spine: `calendar` (Term), `org` (Faculty/Department/Program/Curriculum),
`catalog` (Course), `people` (Person), `employees` (Employee), `students` (Student), `offerings`
(Section). Module dependency direction is **acyclic** and one-way: `calendar ← org ← catalog ←
people ← employees ← students ← offerings` (a later module imports earlier ones for existence
checks; never the reverse). No event bus yet — cross-module reads go through the other module's
**service** (`exists`/`get`/`namesByIds`), never its collection.

- **Shared persistence foundation** (`apps/api/src/database/`): every domain schema calls
  `applyBaseSchema(schema)` (adds `tenantId`/`campusId`/`createdBy`/`deletedAt` + indexes; keep
  `timestamps` + `optimisticConcurrency` in the `@Schema()` decorator so Mongoose wires the hooks at
  construction). Every repository extends `BaseRepository<TDoc>` (tenant-scoped, soft-delete-aware
  paginated/searchable CRUD + `withTransaction`). `DocOf<T> = HydratedDocument<T & BaseFields>`.
- **Partial unique indexes are mandatory for business keys.** Use
  `uniqueWhenActive(schema, fields, extra?)` (→ `unique` + `partialFilterExpression: { deletedAt: null,
...extra }`) for `studentNo`, `employeeNo`, `course.code`, `faculty/dept/program.code`,
  `(program,version)`, `(term,course,sectionCode)`, `nationalId` (with `{ $exists: true }`). A plain
  unique index + soft delete permanently blocks key reuse — never do that.
- **Scope is non-optional.** Repo methods take a `RepoContext { tenantId, campusId, userId }`;
  `RequestContext` is structurally a superset and passes straight through. Reads always filter
  `tenantId` + `deletedAt: null`.
- **Record-level scope is enforced in the service, not CASL** (the policies guard is still deferred).
  Worked example: a `Student`/`Parent` may read only their own record (`Student.personId ===
ctx.personId`); broad readers (privileged roles + Advisor/Faculty) see all. Unauthorized reads
  return **404, not 403** (don't leak existence). `RequestContext` now carries `personId` for this.
- **Append-only history primitive:** status/standing changes write an immutable event
  (`buildStatusEventSchema`, `createdAt`-only) **and** update the denormalized current value in the
  **same transaction**, guarded by `status: from` in the update (lost-update-safe). Never PATCH a
  status in place without an event. Curriculum requirements are append-only too — a change is a new
  version, never an edit.
- **Cross-document invariant pattern (Section schedule conflict):** serialize per-term writes by
  `$inc`-ing a `section_scheduling_locks` doc (unique on `tenantId,termId`) inside the transaction,
  so a losing concurrent writer retries and re-reads the winner's committed section before its own
  interval-overlap check. This is the template for any multi-document invariant; always ship the
  concurrency race test (`mongodb-memory-server` single-node replica set).
- **DTOs** live in `packages/shared/src/sis/*` (one Zod file per context, `.strict()` to reject
  unknown fields). Controllers are thin: `@Body() body: unknown` → `schema.parse(body)` → service.
  Reference fields validate shape (`objectIdSchema`), not existence (services do that).
- **Enum/union `@Prop`s need an explicit `type: String`** (reflect-metadata can't infer a union).
- **PII:** `nationalId` is never returned raw (`hasNationalId` only) and is in the audit redaction
  set. Add any new sensitive field to `SENSITIVE_KEYS` in `audit.service.ts`.
- **Permissions** added to `@ums/shared` `PERMISSIONS` (flat `<resource>.<action>`, single-word
  resource so the ability factory's capitalize-to-subject still works). Every list endpoint is
  paginated + searchable; every mutating route is `@RequirePermissions`-gated (default-deny) and
  audited by the global interceptor.
- **Seed:** `pnpm --filter @ums/api seed` (dev only; clears SIS collections then drives the real
  services via a lean `SeedModule` — no guards/throttler/gateway).
- **Web slice:** server components fetch the API with the user's bearer token (token stays
  server-side) via `lib/session.ts` (`getServerContext`) + `lib/api.ts`. RBAC-aware: pages gate on
  `me.permissions`. Screens: Course Catalog, Student Directory, Student Profile (status/standing
  timelines). _(ponytail: plain Tailwind tables for now; swap in HeroUI data-grids when interactive
  sorting/inline actions are needed.)_
- **Deferred (do NOT silently resolve):** advisor→advisee scoping (Advisor currently has broad
  `student.read`; needs User→Employee link); blocking Person delete while a Student/Employee
  references it (would invert the dependency direction — needs an orchestrator/event); campus-level
  filtering in `BaseRepository` (only `tenantId` is auto-applied today).

## Repo specifics (Phase 3 — Registration / Enrollment)

`enrollment` is the **highest** module (imports students, offerings, catalog, calendar; nothing
imports it). An `Enrollment` is a student's registration in a section for a term.

- **Seat allocation is the canonical overbooking invariant.** `Section` carries a denormalized
  `seatsTaken`; a seat is taken with an **atomic guarded** `findOneAndUpdate(_id + $expr:{$lt:[
'$seatsTaken','$capacity']}, {$inc:{seatsTaken:1}})` (returns null when full) and released with a
  `seatsTaken>0`-guarded `$inc:-1`. The guard lives in the query, so two registrations can never
  take the same last seat. The enroll flow runs seat-reservation + the enrollment insert in **one
  transaction** — the mandatory concurrency test proves exactly one of two racing registrations wins.
  _(Note: a read-then-write seat check also happens to be safe under Mongo transactions because both
  writers touch the same section doc and one write-conflicts; the atomic form is still preferred —
  it doesn't rely on retry semantics.)_
- **Cross-module writes take a `session`.** `SectionService.reserveSeat/releaseSeat(id, ctx,
session)` are called from inside the enrollment repository's transaction — the session is the only
  thing that crosses the module boundary, never the collection. This is the template for any
  invariant spanning two contexts.
- **Denormalize what the invariant reads.** Enrollment stores `scheduleSlots` + `credits` copied
  from the section at enroll time, so the time-conflict and credit-load checks read only the
  student's enrollments (no per-section joins). Stale copies after a section reschedule are a known,
  accepted edge (re-sync is a future concern).
- **Enrollment invariants** (all tested, checked inside the txn before reserving a seat): open
  registration window (`Term.status ∈ {RegistrationOpen, AddDrop}`), student is enrollable
  (`active`/`probation`), no duplicate section, no duplicate course-in-term, no schedule overlap,
  and `≤ MAX_TERM_CREDITS` (24). Partial-unique on `status:'enrolled'` for `(student,section)` and
  `(student,course,term)` so a dropped row doesn't block re-enrolling. **Drop** frees the seat inside
  a transaction, only within the add/drop window.
- **Self-service vs staff.** Students self-register via `course.register` on `/enrollments/me[/:id]`
  (their `studentId` is resolved from `personId`; a foreign enrollment id returns 404, not 403).
  Staff use `enrollment.read`/`enrollment.manage` on `/enrollments` with an explicit `studentId`.
  `StudentService.getInternal` is the scope-free cross-module read (callers authorize themselves).
- **Deferred (do NOT silently resolve):** prerequisite-by-completion enforcement (needs the grading
  phase for "passed X") and curriculum-eligibility (only courses in the student's active curriculum)
  — both are eligibility policies layered on later; enrollment today enforces only self-contained
  invariants. Section reschedule does not re-validate existing enrollments' denormalized slots.

## Repo specifics (Phase 4 — Grading & Transcripts)

`grading` sits **above** enrollment (imports enrollment, offerings, catalog, calendar, students,
employees; nothing imports it). A `Grade` is a student's grade for one enrollment.

- **First record-level ABAC via the User→Employee link.** Faculty may submit grades only for
  sections they instruct: resolve the caller's Employee from `RequestContext.personId`
  (`EmployeeService.findByPersonId`) and require `employeeId ∈ Section.facultyIds`. Privileged roles
  (`PRIVILEGED_ROLES`) grade any section; everyone else is instructor-scoped. This is still enforced
  **in the service, not CASL** (the policies guard remains deferred). A write scope failure is
  **403** (the resource is known); a transcript read failure is **404** (don't leak a student's
  existence), mirroring Phase 2.
- **Grade lifecycle = `submitted → published`** (no `draft` — a submit is a submitted grade;
  YAGNI). Faculty `submit`/correct while submitted; a Registrar `publishSection` flips a section's
  submitted grades to `published`. A **published grade is immutable** — re-submit throws Conflict
  (append-only academic history). Only published grades appear on the transcript / count toward GPA.
- **Grade window = `Term.status === 'InProgress'`.** Grades can't be entered before classes run or
  after the term closes (`Closed` freezes results). Enroll during `RegistrationOpen`/`AddDrop`, then
  the term advances to `InProgress` to grade (the lifecycle is forward-only, one step at a time).
- **One grade per enrollment**, via `uniqueWhenActive(schema, {tenantId, enrollmentId})`. `submit` is
  an **upsert** (`findOneAndUpdate … {upsert:true}` filtered `status:{$ne:'published'}`); a
  concurrent first-time submit loses on the unique index (E11000) and **retries as an update**, so
  there is always exactly one grade (the grading concurrency test proves it). No transaction needed —
  the invariant lives on a single document.
- **Grade scale + GPA are pure functions in `@ums/shared`** (`grade.ts`, unit-tested first):
  `GRADE_LETTERS`/`GRADE_POINTS` (4.0 scale, A…F, all GPA-weighted), `gradePoints`, `isPassing`
  (non-F), `computeGpa` (credit-weighted, rounded to 2 dp). `GradingService.passedCourseIds` (published
  - passing) is the read that prerequisite enforcement will consume.
- **Denormalize for the append-only read.** A grade copies `courseCode`/`courseTitle`/`credits` and
  `termName` at submit time, so the transcript groups by term and computes term-GPA/CGPA reading only
  grades (no joins) — and records the term name _as it was_, which is what a historical transcript
  must show. Transcript is a computed read model (no separate collection).
- **Permissions:** `grade.submit` (Faculty + SuperAdmin) enters grades; `grade.publish` (added to
  **Registrar** + **Admin** + SuperAdmin) publishes; `grade.read` gates the gradebook + transcripts.
  Routes: `POST /grading` (submit), `GET /grading/sections/:id` (gradebook, instructor/privileged),
  `POST /grading/sections/:id/publish`, `GET /grading/transcripts/me|:studentId`.
- **No `grade_status_events` collection (deliberate).** The grade doc's `status`/`publishedAt` +
  immutability + the global append-only **audit interceptor** (actor/action/diff on every submit &
  publish) already satisfy "audit every state change" and "append-only academic history." Add a
  distinct grade-change timeline only when a UI needs it; corrections would be explicit reversing
  events then. _(ponytail: named ceiling + upgrade path.)_
- **Deferred (do NOT silently resolve):** wiring `passedCourseIds` into enrollment's prerequisite
  check needs care — enrollment must **not** import grading (that would cycle grading→enrollment→…);
  invert via an injected port/event. Non-GPA marks (`W` withdrawn, `I` incomplete) are out of scope
  (they add a resolution lifecycle). GPA-driven academic-standing recompute (probation) is not wired.
  Faculty can currently read any student's transcript (same broad-reader deferral as Phase 2).

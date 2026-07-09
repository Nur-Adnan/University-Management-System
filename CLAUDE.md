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
- **Deferred (do NOT silently resolve):** ~~prerequisite-by-completion~~ (now enforced in Phase 4 via
  the `PREREQUISITE_PORT` inversion — see below) and curriculum-eligibility (only courses in the
  student's active curriculum, still deferred). Section reschedule does not re-validate existing
  enrollments' denormalized slots.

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
- **Prerequisite-by-completion is enforced (the enrollment↔grading cycle-break template).** Enrollment
  must gate registration on "has the student passed every prerequisite," but that fact lives in
  grading, and grading already imports enrollment — a direct dependency would cycle. The inversion:
  enrollment defines a port (`PREREQUISITE_PORT` token + `PrerequisiteChecker` interface,
  `enrollment/prerequisite.port.ts`) and injects it **`@Optional()`** (null → no gate, so enrollment
  still boots/tests standalone). Grading provides `AcademicHistoryService` — an **enrollment-free**
  read model (depends only on `GradeRepository`, so binding it introduces no cycle) that implements
  the port; `GradingService.passedCourseIds` delegates to it. A tiny **`@Global`** `PrerequisiteModule`
  binds `PREREQUISITE_PORT → AcademicHistoryService` (`useExisting`), so enrollment resolves the port
  without importing grading. Direction stays one-way: `prerequisite → grading → enrollment`. The
  check runs **before** the enroll transaction (prereqs are stable past grades, so it's race-safe).
  **This is the template for any read enrollment (or another low module) needs from a higher module.**
- **Deferred (do NOT silently resolve):** curriculum-eligibility (only courses in the student's active
  curriculum) is still not enforced; a **staff prerequisite override** (force-enroll) is not built.
  Non-GPA marks (`W` withdrawn, `I` incomplete) are out of scope (they add a resolution lifecycle).
  GPA-driven academic-standing recompute (probation) is not wired. Faculty can currently read any
  student's transcript (same broad-reader deferral as Phase 2).

## Repo specifics (Phase 5 — Billing / Invoicing)

`billing` (invoices + payments) is **invoicing only**, per CLAUDE.md §4 — it does not import or get
imported by enrollment/grading. It depends on `students` (existence + self-scope) and `calendar`
(term existence).

- **This is NOT the General Ledger.** No chart of accounts, no double-entry postings, no
  `GeneralLedger` collection — that storage decision (Postgres vs Mongo-with-strict-discipline)
  remains a deliberate **STOP-and-ask** (CLAUDE.md §4), untouched here. `Payment` is a staff-entered
  record that money was received (cash/bank transfer/other) — **not** a payment-gateway integration;
  no card data, no webhook. Building either remains a STOP-and-ask.
- **All money is integer cents** (`amountCents`/`totalAmountCents`/`amountPaidCents`), never a float —
  the load-bearing decision that keeps a credit-heavy domain from drifting. `Invoice.totalAmountCents`
  is always **server-computed** from `lineItems` (`sumLineItems`, unit-tested first) and never
  accepted from the client, so the two can never disagree.
  See [[phase-status]] for the running test count.
- **Overpayment is the canonical concurrency invariant here (the billing analogue of overbooking).**
  `BillingRepository.applyPayment` is a single guarded `findOneAndUpdate` — `$expr` checks
  `amountPaidCents + payment ≤ totalAmountCents` **and** `status ≠ 'void'` in the same atomic
  operation as the `$inc`, exactly mirroring `SectionRepository.reserveSeat`. Two concurrent payments
  can never push an invoice past its total; the mandatory concurrency test proves it. Voiding is
  guarded the same way (`amountPaidCents: 0` in the filter), so a payment racing a void can't be
  silently lost.
- **Idempotency keys on the payment endpoint** (CLAUDE.md §8). `recordPayment` looks up
  `Payment.idempotencyKey` (partial-unique per tenant) **before** doing any write; a hit returns the
  original payment unchanged (no double-apply). If two identical retries still race past that check,
  the loser's insert hits E11000 inside the transaction and the service re-reads and returns the
  winner — the same "retry-as-read" shape as grading's upsert race, adapted to an append-only insert.
- **Invoice lifecycle = `issued → partially_paid → paid`, plus a separate terminal `void`.** Status is
  always derived from `amountPaidCents` vs `totalAmountCents` after a guarded increment — never
  client-settable. `void` is only reachable while `amountPaidCents === 0` (voiding a paid invoice
  would need a refund/reversal flow — deliberately out of scope). Re-voiding an already-void invoice
  is a no-op (idempotent), matching the `EmployeeService.changeStatus` early-return convention.
- **Scope mirrors Phase 2/4 exactly**: a Student reads only their own invoices (`personId` →
  `StudentService.findByPersonId` → compare `studentId`); `PRIVILEGED_ROLES` (reused, not a new
  role-list) read/manage any. Unauthorized self-scoped read is **404, not 403** (don't leak
  existence). `invoice.manage` (record payment, void) is granted only to **FinanceOfficer** (+
  SuperAdmin) — Registrar/Admin keep read-only oversight, matching the existing separation between
  academic and finance duties (Registrar has never held an `invoice.*` write permission).
- **No fee-schedule/auto-billing engine.** There is no `FeeStructure` tied to program/term/credit-hour
  — a Finance Officer creates an invoice with explicit line items (`POST /billing/invoices`). Building
  automatic tuition calculation from enrolled credits needs a pricing policy this repo doesn't have
  yet (no master-plan doc is checked in); guessing one would risk getting real money math wrong.
  **Deferred, ask before building:** fee-schedule automation, a staff billing web UI (only student
  self-service "My Invoices" exists), refund/reversal of a paid invoice, and any overdue-invoice
  automation (`dueDate` is stored; nothing currently reads it).

## Post-Phase-5 independent review + hardening

Before any further feature work, the entire uncommitted diff (Phases 1–5, ~9K lines, never
independently reviewed) was reviewed cold by five independent agents scoped by area (IAM/audit,
billing, enrollment/grading/prerequisite, SIS spine/database, and a dedicated silent-failure sweep).
Three **Critical** findings, all genuine and reproduced with a failing test first, then fixed:

- **Billing: `GET /billing/invoices` (staff list) had no record-level scope.** `BillingService.list`
  took a bare `RepoContext` (not `BillingScope`), so it couldn't branch on caller identity — any
  Student/Parent (who legitimately hold `invoice.read` for their _own_ invoices) could list every
  invoice tenant-wide, or target `?studentId=<victim>`. `BillingService.get` had the scope check;
  `list` simply never got it. **Fixed:** `list` now takes `BillingScope` and forces non-privileged
  callers to their own resolved `studentId`, ignoring any client-supplied one — mirroring
  `StudentService.list`'s existing `isBroadReader` pattern. **Lesson: a scope check added to one
  method of a resource (`get`) does not imply a sibling method (`list`) inherited it — audit every
  entry point to a resource, not just the one you tested.**
- **Enrollment: concurrent registrations in _different_ sections could jointly breach the credit cap
  or double-book a student's schedule.** The seat-overbooking guard only protects the _single shared
  section document_; two enrollments into two different sections touch two different documents, so a
  snapshot-read-then-check race had no serialization point at all (proven with a concurrency test
  that failed exactly as predicted before the fix). **Fixed:** `EnrollmentRepository.withStudentTermLock`
  — a per-(tenant, student, term) lock doc `$inc`ed first inside the transaction, the same template as
  `SectionRepository.withTermSchedulingLock`, now used a second time. **This is the general lesson:
  any invariant that reads across multiple documents needs an explicit shared serialization point —
  Mongo transactions alone only protect documents two writers actually both touch.**
- **Org: `Curriculum.activate` could leave two active versions for one program.** Same root cause as
  above — activating two different _draft_ versions concurrently touches two distinct documents (no
  existing active row to write-conflict on), so both could commit active. A partial-unique index
  (`{tenantId,programId,status:'active'}`, the existing `uniqueWhenActive` idiom) was added as a
  data-integrity backstop, but **did not reliably prevent the race by itself** (verified empirically —
  the concurrency test still failed with it as the only fix). The actual fix is the same per-program
  lock-doc pattern (`CurriculumRepository`'s new `locks` model) used for the other two. **Non-obvious
  correctness lesson, confirmed by writing the test before assuming the fix worked: a partial-unique
  index is a real invariant guarantee but is not by itself a proven concurrency-serialization
  mechanism for two documents that neither writer would otherwise touch — verify empirically, don't
  assume.** Also non-obvious: activation isn't a scarce resource like a seat, so the correct fix does
  **not** reject either caller — both `activate()` calls legitimately succeed; the lock only
  guarantees the _outcome_ (exactly one active) is consistent regardless of serialization order. Not
  every concurrency fix should produce a rejection — judge by what the operation actually means.

Smaller fixes applied (Warning/Info tier, no test needed where behavior was already correct or the
gap was purely operational visibility): billing idempotency keys are now verified against
`invoiceId`+`amountCents` on replay (a reused key for a different payment now rejects with Conflict
instead of silently misattributing or dropping money — tested); `TRUST_PROXY` env var wired via
`app.set('trust proxy', ...)` in `main.ts` (req.ip was wrong for both rate-limiting and audit IP
behind any reverse proxy; defaults to untrusted, matching prior behavior, since the correct hop count
is deployment-specific); `SupabaseTokenService.verify()` now logs the real cause before mapping to a
generic 401 (a JWKS outage was previously indistinguishable from an ordinary bad token — zero log
trace either way); `main.ts`'s `bootstrap()` now has a `.catch()` (previously an unhandled rejection,
inconsistent with `seed.ts`'s own pattern in the same repo); `EnrollmentService.assertPrerequisites`'s
catch now only silently falls back to a raw course id for a genuine `NotFoundError`, logging anything
else instead of masking a real infra fault as "course not found"; the global exception filter now
strips `user:pass@` credential patterns from 5xx server logs (narrowly targeted at connection-string
leakage, not a general PII scrubber — that would need pattern-matching too open-ended to build
reliably); `SectionService.update` now re-checks for a closed term (only `create` did before, so a
section could be silently rescheduled after its term froze — tested); grading's "any section /
any transcript" role set was narrowed from the generic `PRIVILEGED_ROLES` to a dedicated
`GRADING_OVERSIGHT` list excluding FinanceOfficer/HR (currently unreachable since neither role holds
a `grade.*` permission, but the scope check shouldn't silently widen if that ever changes).

**Reviewed and deliberately left as findings, not fixes** (documented here so they aren't silently
resolved later without a decision): audit records carry no request diff or created-entity id — only
actor/action/method/path/status/ip (a real gap against CLAUDE.md §8's "diff" requirement, but
enriching every mutating service to emit one is a larger, deliberate design task, not a drive-by fix);
401s are never audited (only 403/5xx); audit rows always stamp `tenantId:'system'` (harmless in
single-tenant v1, `AuditEntry` has no `tenantId` field yet); the CASL ability's `ownerId` is the Mongo
`User._id` while every service scope check actually keys on `personId` — a latent mismatch for
whenever the deferred policies guard is finally wired, not exploitable today since CASL isn't
enforced yet; `UserStatus:'invited'` is declared but nothing ever sets it — no invite flow exists, so
building a block-on-invited check now would be speculative; a failed/retaken course's GPA-averaging
policy (does a retake replace the F, or do both count?) is a policy decision, not a bug; a misleading
error message when `applyPayment` returns null for a void-race vs. an overpay (both currently say
"would exceed the outstanding balance"); a similarly misleading message on the very first concurrent
section-create in a brand-new term (fails safe, just mislabeled); duplicate-key message misattribution
on the Employee/Student 1:1 person-link race (cosmetic).

**114 tests** (shared 14 in 3 files, API 100 in 18 files — up from 108 before this pass),
build/lint/typecheck green, seed smoke unaffected. No new module boundaries crossed; every fix stayed
within the module that owned the bug.

## Repo specifics (Phase 6 — In-app Notifications)

`notifications` is the **highest** module (imports `students` for recipient resolution; nothing
imports it). It also introduces the repo's first **domain-event backbone** and its first **web
mutation**. Design spec: `docs/superpowers/specs/2026-07-10-notifications-design.md`. Scope is
deliberately tight — persisted inbox generated from one event; realtime + broadcasts deferred.

- **Domain-event bus (the §1 "thin wrapper").** `apps/api/src/events/domain-event-bus.ts` wraps one
  Node stdlib `EventEmitter`, typed against a shared `DomainEventMap` (`@ums/shared`). A `@Global`
  `EventsModule` provides it, so a producer needn't import it. `emit` is fire-and-forget; **`on`
  wraps every subscriber in try/catch (+ `.catch` for async) so a subscriber failure can never
  propagate into the publisher** — a notification that fails must not roll back the grade publish
  that triggered it. This is the template for all future cross-module event effects; prefer it over a
  direct service call when the effect is a side-channel (notify, index, denormalize), keep a direct
  service call for a synchronous read/invariant.
- **Producer = grading, decoupled.** `GradingService` injects the bus **`@Optional()`** (same pattern
  as `PREREQUISITE_PORT` — grading still boots/tests standalone; absent bus → no emit). `publishSection`
  snapshots the `submitted` grades **before** the flip, then emits `grade.published` **only when
  `markSectionPublished` actually flipped > 0** — so a concurrent double-publish (loser flips 0) emits
  nothing and produces no duplicate notifications. grading does **not** import `notifications`.
- **Consumer = notifications.** `NotificationService` subscribes in `onModuleInit`, resolves
  `studentId → personId` via a new lean `StudentService.personIdsByIds` (`$in`), and creates one
  notification per student. Best-effort, **system-generated** (ctx `userId:'system'`, `tenantId` taken
  from the event so it lands in the right tenant). Text is **rendered English snapshotted at creation**
  (a notification is a historical record; i18n deferred with the rest of the web).
- **Recipient key = `personId`** (not userId), consistent with every other self-scoped read
  (`RequestContext.personId`). Schema `Notification { personId, type, title, body, link?, readAt }` +
  base fields; indexes `{tenantId,personId,createdAt}` (inbox) and `{tenantId,personId,readAt}`
  (unread count). `markRead` filters on `{_id, personId}` (not `readAt`) so `matchedCount`
  distinguishes **404 (not yours / unknown)** from an idempotent already-read no-op.
- **Permission `notification.read`** (added to `@ums/shared`) gates all four self-scoped routes
  (`GET /notifications/me`, `.../unread-count`, `POST .../:id/read`, `POST .../read-all`); mutations
  audited by the global interceptor. Granted to **Student only** for now (the sole v1 recipient) —
  broaden when other roles get triggers. The route only ever exposes the caller's own inbox.
- **Web:** an async `NotificationBell` (self-contained: re-derives context, so no page threads a
  token — _ponytail: costs a second `/me` per page; thread the count down if latency matters_) +
  `/notifications` inbox. Mark-read / mark-all-read are the repo's **first Next server actions**
  (`app/notifications/actions.ts`, `'use server'`) — read the token via `getServerContext`, POST,
  `revalidatePath`.
- **Deferred (do NOT silently resolve):** realtime Socket.IO push + the WS JWT-auth + origin
  allowlist the `EventsGateway` stub still demands; staff broadcasts/announcements; invoice/payment/
  enrollment triggers; notification preferences / email / SMS channels / digests; notification-text
  i18n. Multi-tenant: the event carries `tenantId`, but the handler's system context is otherwise
  single-tenant-shaped (fine for v1).

**123 tests** (shared 14, API 109 in 20 files — +3 event-bus, +5 notifications, +1 grading emit
producer test), build/lint/typecheck green.

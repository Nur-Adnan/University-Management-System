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
- **TS configs** extend `packages/config/tsconfig/base.json`. API: CommonJS + decorator metadata.
  Web: bundler resolution + JSX. Shared: CommonJS lib emitted to `dist`.
- **Lint:** one flat `eslint.config.mjs` at the root (`@eslint/js` + `typescript-eslint` recommended
  - Prettier). Framework-specific rules can be layered later.
- **Versions are pinned exactly** (no `^`). When bumping, update `minimumReleaseAgeExclude` if the new
  version is younger than the quarantine window, and verify the whole `pnpm build` still passes.

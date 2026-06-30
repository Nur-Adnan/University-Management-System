# University Management System (UMS)

Enterprise UMS/ERP built as a **modular monolith**: Next.js + HeroUI on the web, NestJS + MongoDB
on the API, sharing typed contracts through a Turborepo monorepo.

> Status: **Phase 0 — walking skeleton.** Foundation only (no feature modules yet). The build
> order and architecture decisions live in [`CLAUDE.md`](./CLAUDE.md) — read it before adding code.

## Stack

| Area      | Choice                                                               |
| --------- | -------------------------------------------------------------------- |
| Monorepo  | Turborepo + pnpm workspaces, TypeScript everywhere                   |
| Web       | Next.js 16 (App Router), React 19, HeroUI 3, Tailwind CSS 4          |
| API       | NestJS 11 (REST + Socket.IO), `@nestjs/config` + Zod env validation  |
| Contracts | `@ums/shared` — Zod schemas + inferred types, shared error taxonomy  |
| Infra     | MongoDB 8 (single-node replica set) + Redis 8 via Docker Compose     |
| Quality   | ESLint 10 (flat) · Prettier · Vitest · commitlint · husky · gitleaks |

## Layout

```
apps/
  api/        NestJS API (REST + WebSocket gateway), Zod-validated env
  web/        Next.js App Router app (HeroUI landing)
packages/
  shared/     @ums/shared — DTO/Zod contracts, types, error taxonomy, constants
  config/     @ums/config — shared base tsconfig
```

## Prerequisites

- Node.js >= 22 (see `.nvmrc`)
- pnpm >= 11 (`corepack enable` to match the pinned version)
- Docker (for local Mongo + Redis)

## Getting started

```bash
pnpm install

# start local infra (Mongo replica set + Redis)
docker compose up -d

# copy env templates (defaults work for local dev)
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env

# run both apps (web :3000, api :4000)
pnpm dev
```

Check the API: `curl http://localhost:4000/health` → `{"status":"ok","service":"ums-api",...}`.
Open the web app: <http://localhost:3000>.

## Scripts (run from the repo root)

| Command          | What it does                                          |
| ---------------- | ----------------------------------------------------- |
| `pnpm dev`       | Run all apps in watch mode (Turbo)                    |
| `pnpm build`     | Build every package/app (ordered by dependency graph) |
| `pnpm test`      | Run all unit tests (Vitest)                           |
| `pnpm typecheck` | Type-check every package/app                          |
| `pnpm lint`      | ESLint across the repo                                |
| `pnpm format`    | Prettier write                                        |

## CI

Every PR runs typecheck → lint → test → build plus a gitleaks secret scan
(`.github/workflows/ci.yml`). Third-party actions are pinned to commit SHAs.

## Conventions

This repo is driven by [`CLAUDE.md`](./CLAUDE.md) — architecture, the auth/RBAC model, persistence
conventions, the anatomy of a feature module, and the per-PR Definition of Done. Keep it current.

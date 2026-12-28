# VocalHive Super Admin — Backend Workspace

Backend workspace for the **VocalHive Super Admin Console**. It holds the NestJS API, the BullMQ worker, shared packages and the Next.js Super Admin web app in one pnpm + Turborepo monorepo.

The full build plan is `C:\eservicelab\vh-build\build.md`.

## Current status

**Phase 0 is complete:** workspace skeleton, shared configuration, the navigation tree, the Zod env schema, the local font and asset base, and the asset audit script.

**Phase 1 is complete:** local infrastructure (`docker-compose.dev.yml`), the production-style stack (`docker-compose.yml`), multi-stage Dockerfiles for api, worker and web, the nginx reverse proxy, and Prometheus and Grafana provisioning.

**Phase 2 is complete:** Drizzle schema for all 12 modules (144 tables), the initial SQL migration, migration/seed/reset scripts and the reference seed.

**Phase 3 is complete:** NestJS + Fastify platform kernel in `apps/api` (typed config, Drizzle, Redis, BullMQ producers for all 21 queues, S3/MinIO storage, SMTP mail, Prometheus metrics, Sentry, health checks, outbox writer, Socket.IO `/admin` gateway with Redis adapter and room permissions), OpenAPI at `/api/docs` and `docs/openapi.json`, and the BullMQ worker in `apps/worker` with the outbox dispatcher, repeatable sweep, sample job handlers, health and metrics.

**Phase 4 is complete:** the IAM module in `apps/api/src/modules/iam` with admin login, rotating refresh tokens and reuse detection, 2FA (TOTP and single-use recovery codes), session list/revoke, lockout after 10 failed logins, the global RBAC guard and `@RequirePermission()`, httpOnly cookies with CSRF double-submit, the 5-minute `X-Step-Up-Token` flow, admin users/invitations, roles and permission matrix endpoints, the global audit interceptor with redacted before/after JSON and `GET /api/v1/admin/audit-logs`, and the `admin:reset-password` CLI.

**Phase 5 is complete:** the 9-step Installation Wizard API under `/api/v1/admin/setup`, the install scripts (`scripts/install.sh`, `scripts/install.ps1`, `scripts/setup-env.mjs`, `scripts/wait-for-health.mjs`) and the `pnpm setup` variants. The wizard creates the first Super Admin safely, encrypts integration secrets, locks itself after completion and rotates the setup token.

**Phases 6–14 are complete:** the Next.js console with all modules and routes, the 11 reports with CSV/PDF export and schedules, and the Phase 14 Platform pages (`/platform/settings`, `/platform/security`, `/platform/monitoring`, `/platform/audit-logs`, `/platform/error-logs`) with governance APIs, hardening, observability, runbook, coverage map and acceptance checklist. See `docs/architecture.md`, `docs/mobile-coverage.md`, `docs/runbook.md` and `docs/acceptance-checklist.md`.

## Requirements

- Node.js 22 or newer (LTS)
- pnpm 10
- Docker with Compose v2 (for the local stack and images)

## Workspace layout

| Path | Purpose |
|---|---|
| `apps/api` | NestJS + Fastify HTTP API, platform kernel module and Socket.IO gateway on `:4000` |
| `apps/worker` | BullMQ workers, outbox dispatcher and schedulers; health and metrics on `:9464` |
| `apps/web` | Next.js Super Admin console (Phase 0 minimal page) |
| `packages/contracts` | Zod env schema, shared result types, navigation tree, queue names, outbox and realtime contracts |
| `packages/ui` | Design tokens and local asset base (fonts, brand, logo tiles, illustrations) |
| `packages/config` | ESLint, Prettier and Tailwind preset (design tokens) |
| `packages/db` | Drizzle schema by module, client, migrations (`drizzle/`), seed and reset scripts |
| `scripts/assets-audit.mjs` | Fails on any external font, icon, image, stylesheet or script link |
| `scripts/install.sh`, `scripts/install.ps1` | Installer: tool checks, `.env` generation, Compose start, health wait, wizard URL and installed check |
| `scripts/setup-env.mjs` | Creates `.env` from `.env.example` with strong random secrets; keeps an existing `.env` unless `--force` |
| `scripts/wait-for-health.mjs` | Waits for Compose services to report healthy, with a timeout |
| `docker-compose.dev.yml` | Local infrastructure only: PostgreSQL 16, Redis 7, MinIO and Mailpit |
| `docker-compose.yml` | Production-style stack: nginx, web, api, worker, PostgreSQL, Redis, MinIO, internal Mailpit, Prometheus, Grafana |
| `infra/docker/` | Multi-stage Dockerfiles for api, worker and web (non-root, pruned production dependencies) |
| `infra/nginx/` | `nginx.conf` and the templated server block (reverse proxy, WebSocket, CSP, security headers, TLS-ready) |
| `infra/postgres/` | Init scripts (extensions) for a new PostgreSQL data directory |
| `infra/prometheus/` | Scrape config and alert rules |
| `infra/grafana/` | Datasource and dashboard provisioning, with API and infrastructure dashboards |
| `docs/` | Architecture, runbook, mobile coverage map, acceptance checklist, asset notes and licences, generated `openapi.json` |
| `scripts/backup.sh`, `scripts/restore.sh` | PostgreSQL and Redis backup, safe restore into a target database |
| `scripts/mobile-coverage.mjs` | Generates `docs/mobile-coverage.md` from the section 6 coverage map |

## Quick start

```bash
pnpm install
pnpm check
```

`pnpm check` runs lint, typecheck, build and the asset audit in that order.

## Local infrastructure (Docker)

Start the local services (PostgreSQL, Redis, MinIO, Mailpit):

```bash
docker compose -f docker-compose.dev.yml up -d
docker compose -f docker-compose.dev.yml ps
```

Dev ports: PostgreSQL `5432`, Redis `6379`, MinIO API `9000` and console `9001`, Mailpit SMTP `1025` and UI `8025`. Change them in `.env` (`POSTGRES_PORT`, `REDIS_PORT`) if a port is already in use. The dev compose file has throwaway defaults and works without a `.env` file. The dev API and worker on the host use `SMTP_HOST=localhost` and `SMTP_PORT=1025`, which reaches the dev Mailpit.

`docker compose config` validates the production-style stack even without a `.env` file: the secret variables fall back to the same placeholders as `.env.example`. Before you start the stack for real, either run the installer (see Installation Wizard) or copy `.env.example` to `.env` and replace every `replace-with-...` value:

```bash
cp .env.example .env   # then edit the placeholders
docker compose config
docker compose up -d --build
docker compose ps
```

In that stack nginx is the only public entry point (port 80). It serves the web app on `/`, proxies `/api` and `/api/docs` to the api, proxies `/socket.io` with WebSocket upgrade, and serves Grafana at `/grafana` only for private network addresses. Prometheus is reachable only on the internal Docker network and has no host port. Grafana has no host port either; use `http://localhost/grafana/`. PostgreSQL, Redis, MinIO, Mailpit, Prometheus and Grafana sit on a network with no internet route; api, worker and nginx also join the edge network.

Mail in the production-style stack: the api and worker containers use `SMTP_HOST=mailpit` and `SMTP_PORT=1025` by default, which reaches the internal Mailpit service. This keeps the mail health check green and captures mail inside the stack. To send real mail, set `PROD_SMTP_HOST` and `PROD_SMTP_PORT` (plus `SMTP_USER`, `SMTP_PASSWORD` and `PROD_SMTP_SECURE` when needed) in `.env`, then run `pnpm stack:recreate -- --no-build`.

Nginx keeps the api address from when it started. Run `pnpm stack:recreate` after an api or worker code change. The script builds both images, recreates `api` and `worker`, waits for health, reloads nginx so it resolves the new api address, and checks API health through nginx. Add `-- --no-build` to skip the image build when only container settings changed.

- Nginx health: `GET http://localhost/healthz`
- API health (through nginx): `GET http://localhost/api/v1/admin/health`
- Grafana: `http://localhost/grafana/` (private network addresses only)
- TLS: see the commented HTTPS server block in `infra/nginx/templates/default.conf.template`.
- MinIO note: MinIO's own Docker Hub and Quay images are not anonymously pullable any more, so this stack uses `bitnamilegacy/minio:2025.7.23-debian-12-r5` with `MINIO_BROWSER=on` (the console is on port 9001 in dev and on the internal network in production).

## Scripts

| Script | Action |
|---|---|
| `pnpm dev` | Run all dev tasks through Turborepo |
| `pnpm build` | Build every workspace package and app |
| `pnpm lint` | ESLint over the workspace |
| `pnpm format` / `pnpm format:check` | Prettier write / check |
| `pnpm typecheck` | TypeScript `--noEmit` in every workspace package |
| `pnpm assets:audit` | Scan source and build output for external asset links |
| `pnpm docs:coverage` | Regenerate `docs/mobile-coverage.md` from `packages/contracts/dist/coverage.js` (build contracts first) |
| `pnpm check` | lint + typecheck + build + assets:audit |
| `pnpm db:generate` | Generate a new SQL migration from the Drizzle schema (`packages/db/drizzle`) |
| `pnpm db:migrate` | Apply pending migrations to `DATABASE_URL` |
| `pnpm db:seed` | Seed reference data |
| `pnpm db:reset` | Development only: drop and recreate the schema, re-apply extensions and migrations |
| `pnpm setup` / `pnpm setup:prod` | Generate `.env` when missing, start the full production Compose stack and wait for healthy |
| `pnpm setup:dev` | Generate `.env` when missing, start only postgres, redis, minio and mailpit, and wait for healthy |
| `pnpm stack:recreate` | Build and recreate `api` and `worker`, wait for health, reload nginx and check API health through nginx (`-- --no-build` skips the build) |
| `bash scripts/install.sh [--dev|--prod] [--force]` | Full installer with tool checks, Compose start, health wait, token/wizard URL and installed check (use `scripts/install.ps1` on Windows PowerShell) |

`pnpm setup` variants do not check tools or print the installed state; use `scripts/install.sh` or `scripts/install.ps1` for the guided flow. The installer never overwrites an existing `.env` unless `--force` is passed, never resets data, and prints "Already installed" plus the login URL on later runs. On an already installed system, `--force` is ignored so existing secrets and data stay valid.

## Platform kernel (Phase 3)

Build and start the API and worker against the dev stack:

```bash
docker compose -f docker-compose.dev.yml up -d
pnpm db:migrate
pnpm build
node apps/api/dist/main.js      # or: pnpm --filter @vocalhive/api start
node apps/worker/dist/main.js   # or: pnpm --filter @vocalhive/worker start
```

In development the API binds `127.0.0.1:4000` and the worker `127.0.0.1:9464` (`HOST` in the environment; Compose sets it to `0.0.0.0`). Both read the repo-root `.env` through `loadEnv()`.

- API liveness: `GET http://127.0.0.1:4000/health` and `GET /api/v1/admin/health/live`
- API dependency health: `GET http://127.0.0.1:4000/api/v1/admin/health` (checks database, Redis, S3 buckets, SMTP and BullMQ; 200 when core services are up, 503 when database or Redis is down). Through the production nginx: `GET http://localhost/api/v1/admin/health`; the production stack uses its internal Mailpit unless `PROD_SMTP_HOST` is set, so all five checks report `up`. On start-up the API warms the database, Redis, queue and SMTP connections before it starts listening, so the first health call does not pay for cold connection setup. Each check has a 10 second timeout; database or Redis down returns 503, other services down returns 200 with `degraded`.
- OpenAPI UI: `http://127.0.0.1:4000/api/docs`, JSON at `/api/docs-json`; `pnpm --filter @vocalhive/api build` also writes `docs/openapi.json`
- Prometheus metrics: API `GET /metrics`, worker `GET /metrics`; worker health `GET http://127.0.0.1:9464/health`
- Errors always use `{ "error": { "code", "message", "details", "requestId" } }`; responses carry `x-request-id`

Platform kernel details:

- **Queues:** the 21 BullMQ queues from build.md section 9.5 are registered by `QueueService` in the API. The worker starts one BullMQ `Worker` per queue from the shared `queueNames` list; queues without a feature processor yet acknowledge jobs with `{ skipped: true }` and log at debug level.
- **Outbox:** services insert an `outbox_events` row in the same transaction with `OutboxService.write(tx, input)`, then call `OutboxService.wake(id)` after commit. The worker claims pending rows with `FOR UPDATE SKIP LOCKED`, publishes the payload to a BullMQ queue and/or the realtime Redis channel, and marks the row `sent`. Failures retry with exponential backoff and become `failed` after `OUTBOX_MAX_ATTEMPTS`. A repeatable `outbox-sweep` job runs every `OUTBOX_SWEEP_INTERVAL_MS` (default 5000).
- **Realtime:** Socket.IO namespace `/admin` with `@socket.io/redis-adapter`. The client sends an access JWT in `auth.token` (or `Authorization: Bearer` / `vh_access` cookie). The JWT payload needs `sub`, `exp`, `permissions` and optional `roles`. Rooms are granted by permission: `overview:events` -> `overview.dashboard.view`, `finance:events` -> `finance.wallets.view`, `live:events` -> `engagement.livestreams.view`, `support:events` -> `operations.support.view`. Clients ask for rooms with `auth.rooms` at connect or emit `rooms:subscribe` with `{ rooms: [...] }`; the server answers `rooms:joined` with `{ rooms, denied }` and emits `auth:error` before closing rejected connections. The worker publishes events to the Redis channel `vocalhive:realtime:events`; the gateway forwards them to the target rooms. Event payloads must never contain PII.
- **Storage:** the API creates the four buckets on startup when MinIO is reachable (`vocalhive-public`, `vocalhive-media`, `vocalhive-private`, `vocalhive-exports`). Presigned uploads check a MIME allow-list and size limit per bucket; SVG is not allowed in the public bucket.
- **Observability:** Prometheus metric names match `infra/prometheus/alerts.yml` (`http_requests_total`, `http_request_duration_seconds_bucket`, `queue_depth`, `job_duration_seconds`, `jobs_total`, `db_pool_connections`, `db_pool_max`, `outbox_pending`, `outbox_lag_seconds`, `vocalhive_api_up`, `vocalhive_worker_up`). Sentry initialises only when `SENTRY_DSN` is set. Pino logs redact tokens, cookies and password fields.
- **Validation:** `ZodValidationPipe` in `apps/api/src/platform/api/zod-validation.pipe.ts` validates request bodies and queries with schemas from `packages/contracts`; errors return `400 VALIDATION_ERROR` with issue paths.

## IAM and audit (Phase 4)

All admin routes are under `/api/v1/admin`. Public routes are login, refresh, invitation acceptance, health, liveness, metrics and `/api/docs`. Every other route needs an access token (`Authorization: Bearer` or the httpOnly `vh_access` cookie).

- **Login and sessions:** `POST /api/v1/admin/auth/login` returns `{ data: { accessToken, refreshToken, csrfToken, admin, ... } }` and sets `vh_access` (httpOnly, 15 min), `vh_refresh` (httpOnly, 30 days, path `/`) and `vh_csrf` (readable). `POST /api/v1/admin/auth/refresh` rotates the refresh token; reuse of a revoked or rotated token revokes the whole token family and its sessions. `POST /api/v1/admin/auth/logout`, `GET /api/v1/admin/auth/me`, `GET /api/v1/admin/auth/sessions` and `DELETE /api/v1/admin/auth/sessions/:id` manage the current admin. Login lockout applies after 10 failed attempts for 15 minutes (`423 ACCOUNT_LOCKED`); attempts are recorded in `login_attempts`.
- **2FA:** `POST /api/v1/admin/auth/2fa/setup`, `/2fa/verify` (returns 8 recovery codes once) and `/2fa/disable` (password re-entry). The TOTP secret is encrypted at rest with AES-256-GCM using `ENCRYPTION_KEY`; admin passwords use Argon2id.
- **CSRF and step-up:** mutations authenticated by cookie need `X-CSRF-Token` equal to the `vh_csrf` cookie. High-risk routes need `X-Step-Up-Token` from `POST /api/v1/admin/auth/step-up` (password or TOTP, valid 5 minutes and bound to the admin session).
- **RBAC and people:** seeded roles and permissions from `packages/db/src/seed/reference-data.ts`. `@RequirePermission()` checks the live admin roles/permissions; missing permission returns `403 FORBIDDEN`. `GET/POST /api/v1/admin/admins`, `GET /api/v1/admin/admins/:id`, invitation routes, `PATCH /api/v1/admin/admins/:id/status`, `POST .../revoke-sessions` and `.../unlock` serve `/people/admins`; `GET /api/v1/admin/roles`, `GET /api/v1/admin/permissions`, `POST /api/v1/admin/roles` and `PATCH /api/v1/admin/roles/:id` serve `/people/roles`. Seeded system roles are read-only; only a Super Admin can grant high-risk permissions.
- **Audit:** the global `AuditInterceptor` writes an `audit_logs` row for every successful mutating admin request with redacted before/after JSON, actor, target, IP, user agent and request id. `GET /api/v1/admin/audit-logs` filters by actor, action, module, target and date range and needs `platform.audit_logs.view`.
- **No default admin:** the reference seed creates roles and permissions only. Create the first Super Admin with the Installation Wizard; `pnpm --filter @vocalhive/api admin:reset-password -- --email <email> [--password <new password>]` resets a password, clears lockout, revokes sessions/tokens and writes an audit row (without `--password` it generates and prints one).

## Installation Wizard (Phase 5)

Run the guided installer:

```bash
bash scripts/install.sh --dev     # local infrastructure only; then run pnpm dev for API and web
bash scripts/install.sh           # full production Compose stack
# Windows PowerShell: powershell -ExecutionPolicy Bypass -File scripts/install.ps1 -Dev
```

The installer checks Node.js 22+, pnpm 9+ and Docker Compose v2, creates `.env` from `.env.example` with random `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY` (32-byte base64) and `SETUP_TOKEN` when `.env` does not exist, starts Compose, waits for healthy containers and prints the wizard URL `http://<WEB_URL>/setup?token=<SETUP_TOKEN>`. It writes the token to `.setup-token` (mode 0600, gitignored) and never prints the generated `.env` secrets. Re-running it against an installed system prints "Already installed" and the login URL; data is not reset.

Wizard routes live in `SetupController` in `apps/api/src/modules/setup` and require the `x-setup-token` header (constant-time compared with `SETUP_TOKEN`) plus per-IP rate limiting. Once `app_settings.installed = true` every route returns `409 INSTALLATION_LOCKED`. Routes and order:

1. `GET /api/v1/admin/setup/status` — checks Node.js, app version, API, PostgreSQL, Redis, S3, writable storage and clock, and returns completed steps for resume. No secrets.
2. `POST /api/v1/admin/setup/general` — platform name, admin URL, support email, currency, timezone, locale and optional logo upload to `vocalhive-public`; writes `app_settings`.
3. `POST /api/v1/admin/setup/database/test` then `POST /api/v1/admin/setup/database/migrate` — connectivity, non-secret database info, migration count and latest version; applies pending migrations.
4. `POST /api/v1/admin/setup/cache/test` — Redis round trip, queue registration and queue list.
5. `POST /api/v1/admin/setup/storage/init` then `POST /api/v1/admin/setup/storage/test` — creates the four buckets and writes, reads and deletes a test object.
6. `POST /api/v1/admin/setup/admin-account` — creates exactly one `super_admin` with Argon2id and the password policy (minimum 12 characters); a second attempt returns `409 SUPER_ADMIN_EXISTS`.
7. `POST /api/v1/admin/setup/integrations` — encrypts Paystack, Mureka, SMTP, SMS, Sentry and FCM secrets with AES-256-GCM using `ENCRYPTION_KEY` into `encrypted_secrets`; secrets are returned masked only. Send `{}` to skip.
8. `POST /api/v1/admin/setup/demo-data` — seeds the reference data: roles, permissions, plans, currencies and system settings.
9. `POST /api/v1/admin/setup/complete` — requires the earlier steps, sets `installed = true`, records `install.completed`, rotates and disables the in-memory `SETUP_TOKEN`, and returns the login redirect and Super Admin email.

## Database (Phase 2)

The schema lives in `packages/db/src/schema/`, one file per module (platform, iam, overview, people, finance, studio, mixhive, library, moderation, engagement, operations, reports, governance). All 144 tables from build.md section 9.1 are present. Primary keys are UUIDv7 (generated by the client), timestamps are timezone-aware, money and coin columns are `bigint`, and foreign keys exist only inside a module; cross-module references are plain UUID columns.

```bash
pnpm db:migrate              # apply packages/db/drizzle to DATABASE_URL (local .env)
pnpm db:seed                 # reference data only
pnpm db:reset                # development only
```

The seed is idempotent: running it twice adds no duplicate rows. The reference seed covers roles, permissions (one key per admin action), the role-permission matrix, 11 report definitions, fee rules and coin prices, the 8 gift categories, AI providers (Mureka active, Suno awaiting access) and subscription plans. A re-run keeps roles, permissions and the system role-permission matrix in sync with code, but never resets admin-edited catalogues (fee rules, plans, stores, gift categories, providers) or custom roles.

## Environment

Copy `.env.example` to `.env` and replace the placeholder values. Never commit `.env`.

## Local assets — no external links

All fonts, brand marks, logo tiles and illustrations are stored in this repository and served by the app:

- Fonts: Inter 400/500/600/700 `.woff2` and the OFL licence in `packages/ui/src/assets/fonts/` (copy served by the web app in `apps/web/public/fonts/`).
- Brand, logo tiles and illustrations: `packages/ui/src/assets/` and `apps/web/public/assets/`.
- Icons in the UI come from the bundled `lucide-react` package (added in Phase 6).

See `docs/assets.md` for how to add assets and `docs/assets-licenses.md` for sources and licences.

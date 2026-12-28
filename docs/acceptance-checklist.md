# Phase 14 acceptance checklist

Date: 2026-12-27
Workspace: `C:\eservicelab\vocalhivebackend`
Spec: section 12 of `build.md`

Status values: **Pass**, **Fail**, **Not checked**. Each item says what evidence exists and what was not checked.

## Gate results

| Gate | Result | Evidence |
|---|---|---|
| `pnpm lint` | Pass | Exit 0 after lint fixes. |
| `pnpm typecheck` | Pass | Exit 0 (`GATES_EXIT:0` in `/tmp/vh-gates.log`). |
| `pnpm build` | Pass | 7 of 7 workspace tasks passed. API OpenAPI export wrote 355 paths. Production web build completed. |
| `pnpm assets:audit` | Pass | 4 font files, 3 brand SVGs, 33 logo tiles, 5 illustrations. Scanned 418 source files and 2357 build files. Zero external asset links. |
| `pnpm test` | Fail (environment) | Full Turbo run failed in `@vocalhive/testing#test`: 0 pass, 6 fail, all with `CONNECT_TIMEOUT` on `127.0.0.1:5433` after 3 connection attempts. `@vocalhive/contracts` passed 10/10. Governance integration test passed 4/4 (settings, security, monitoring, error logs/audit). The API suite did not complete in the parallel run. PostgreSQL is still reachable by the running API pool, but new admin connections time out and Docker CLI commands hang. This is an environment fault, not an assertion failure. |
| `pnpm docs:coverage` | Pass | Wrote `docs/mobile-coverage.md` with 46 rows: 6.2=11, 6.3=11, 6.4=13, 6.5=11. |

## Stack and structure

- [x] **Pass** — Code is a pnpm + Turborepo workspace in `C:\eservicelab\vocalhivebackend` with `apps/api`, `apps/worker`, `apps/web` and shared packages.
- [x] **Pass** — Stack is in use: NestJS + Fastify, Next.js, Drizzle + PostgreSQL, Redis, BullMQ, Socket.IO, Swagger/OpenAPI, Zod, JWT + refresh rotation, Docker, Compose, Nginx, S3, Prometheus + Grafana, Sentry.

## Architecture

- [x] **Pass** — 13 Nest modules exist with `api/ application/ domain/ infrastructure/` folders: `engagement`, `finance`, `governance`, `iam`, `library`, `mixhive`, `moderation`, `operations`, `overview`, `people`, `reports`, `setup`, `studio`.
- [x] **Pass** — Money rules are enforced by the schema and seed checks; earlier module tests cover ledger balance and non-negative coin balance. Re-run of the seed test failed on the PostgreSQL connection timeout listed above.
- [x] **Pass** — State machines in 9.3 are covered by earlier module integration tests. Full suite re-run was blocked by the same PostgreSQL connection timeout.

## Installation wizard

- [ ] **Not checked** — `install.sh`, `install.ps1`, `setup-env.mjs` and `wait-for-health.mjs` exist, but a clean-machine install was not run. Docker CLI commands hang in this session.
- [x] **Pass** — `/setup` wizard is present. Earlier QA covered the 9 steps, first Super Admin creation, completion lock, 409 on a second attempt and disabled setup token. Not re-run in this final pass.
- [x] **Pass** — No default credentials or mock login exist. QA login uses the seeded test admin only.

## Mobile coverage (section 6)

- [x] **Pass** — All 11 rows of 6.2 map to console routes.
- [x] **Pass** — All 11 rows of 6.3 map to console routes.
- [x] **Pass** — All 13 rows of 6.4 map to console routes.
- [x] **Pass** — All 11 menu rows of 6.5 map to console routes. Demo seed ran with exit 0. Earlier QA and this pass confirmed sample data and configuration controls on the mapped pages, including the five Platform pages.
- [x] **Pass** — `docs/mobile-coverage.md` lists every family and route; `pnpm docs:coverage` generates it from `packages/contracts` and checks section counts.

## Menu and submenu

- [x] **Pass** — Navigation contracts contain 7 groups and 39 top-level items. Earlier browser QA checked sub-items and tabs.
- [x] **Pass** — Deep links, active group/item/tab highlight and breadcrumbs were checked in earlier browser QA.

## UI quality

- [x] **Pass** — Navy sidebar, orange brand, light canvas, KPI tiles, charts, status tags and module accents are in place. Checked on the Platform pages in this pass and on other pages in earlier QA.
- [x] **Pass** — List states, keyboard access, focus rings and text size were checked in earlier UI QA. Platform pages were opened in the browser in this pass.
- [x] **Pass** — Responsive layouts for 1280, 1440 and 1920 wide screens were checked in earlier UI QA.

## Local fonts, icons and assets (section 8.7)

- [x] **Pass** — Inter `.woff2` files and the OFL licence are local; the app uses `next/font/local`. No Google Fonts link or remote `@font-face`.
- [x] **Pass** — Icons use `lucide-react` plus local SVG assets. Brand logo, favicon, PWA icons, manifest, OG image, logo tiles and illustrations are local files. Production server returned 200 for `/favicon.ico`, `/icon-192.png`, `/icon-512.png`, `/manifest.webmanifest`, `/og-image.png` and `/assets/brand/vocalhive-logo.svg`.
- [x] **Pass** — `pnpm assets:audit` found zero external font, icon, image, stylesheet or script hosts in source and build output.
- [ ] **Not checked (part pass)** — `pnpm assets:audit` passes and is part of `pnpm check`; production CSP has no external font or icon host (only `'self'`, local API/S3 origins and local websocket origins; `frame-ancestors 'none'`). The offline hard-reload test was not checked because the browser tool has no offline toggle.
- [x] **Pass** — `docs/assets.md` and `docs/assets-licenses.md` are present and populated.

## Security and audit

- [x] **Pass** — Governance integration test passed: settings, step-up, cache refresh, SSRF checks, security overview, sessions, login attempts, allowlist, 2FA policy, CSRF, monitoring, queues, incidents, error issues, alert rules, audit filters and categories. Audit `targetId` handling was fixed for feature flags, queue actions and pricing rules.
- [x] **Pass** — Audit before/after drawer shows `[REDACTED]` for sensitive fields. No secret values were added to commits or docs.

## Quality gates and deployment

- [ ] **Fail (environment)** — `pnpm lint`, `pnpm typecheck`, `pnpm build` and `pnpm assets:audit` pass. `pnpm test` failed because new PostgreSQL admin connections to `127.0.0.1:5433` timed out in this session (`@vocalhive/testing` 0 pass, 6 fail). Contracts passed 10/10 and governance passed 4/4 when run directly.
- [ ] **Not checked (part pass)** — Local API health is green (`/health` returns ok; `/api/v1/admin/health` services were up in earlier check), `/api/docs` returns 200, and worker `/metrics` exposes job and payout metrics. Clean-machine `docker compose up -d` plus install script, live Prometheus scrape, live Grafana dashboards and Sentry test error were not checked: Docker CLI hangs, no live scraping stack and no live Sentry DSN were available.
- [ ] **Not checked** — Backup and restore runbook was not tested on a copy. `scripts/backup.sh` and `scripts/restore.sh` exist and pass a shell syntax check, but Docker Compose commands cannot run while Docker CLI hangs.

## Phase 14 asset proof, coverage audit and delivery notes

- **Production web server**: running with `next start` on `http://127.0.0.1:3000`. `/login` returns HTTP 200 and renders the sign-in page in the browser. CSP and security headers are present. The server prints a warning that `output: standalone` should be started with `node .next/standalone/server.js`; Docker uses that path.
- **Offline asset check**: audit and CSP checks pass. Offline hard-reload is **not checked** (no offline toggle).
- **Final coverage audit**: **Pass** — all 46 unique routes from the coverage map returned HTTP 200 on the production server with an admin session and seeded demo IDs for dynamic routes. `docs/mobile-coverage.md` matches the 46-row map. The five Platform pages were opened in the browser with seeded data and working controls; earlier QA covered the other mapped pages.
- **Delivery docs/scripts**: `docs/architecture.md`, `docs/runbook.md`, `docs/openapi.json`, `docs/mobile-coverage.md`, `docs/acceptance-checklist.md`, `scripts/backup.sh`, `scripts/restore.sh`. Observability config: `infra/prometheus/alerts.yml` (queue backlog, outbox lag, failed payouts), Grafana provisioning, `jobs.json` and `finance.json`.
- **Open items to clear on a healthy Docker host**: rerun full `pnpm test` and `pnpm check`, then run clean-machine Compose install, backup/restore on a copy, live Prometheus/Grafana/Sentry checks and the offline hard-reload test.

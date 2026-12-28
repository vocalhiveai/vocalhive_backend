# VocalHive Super Admin — Architecture

## Runtime shape

| Layer | Technology | Path |
|---|---|---|
| API | NestJS 11 + Fastify, Zod validation, Swagger | `apps/api` |
| Worker | BullMQ workers, Prometheus metrics, Sentry | `apps/worker` |
| Web console | Next.js App Router + React + local CSS | `apps/web` |
| Shared contracts | Zod schemas, navigation, coverage map | `packages/contracts` |
| Database | PostgreSQL 16, Drizzle schema and migrations | `packages/db` |
| UI assets | Local fonts, brand SVGs, logo tiles and illustrations | `packages/ui`, `apps/web/public` |

The API is a modular monolith. Each module owns its tables. Modules expose Nest services; they do not read another module's tables. Cross-module side effects use the `outbox_events` table and the worker dispatcher. Money lives in integer minor units (kobo) or integer V-Coins; every wallet movement has balanced double-entry ledger rows.

## Nest modules (13)

| Module | Main responsibility | Owns tables |
|---|---|---|
| `platform` | Config, DB, Redis, queue producers, Socket.IO, S3, mail, metrics, Sentry, health, outbox | `app_settings`, `feature_flags`, `outbox_events`, `idempotency_keys`, `encrypted_secrets` |
| `iam` | Admin login, refresh rotation, 2FA, RBAC, sessions, invitations, audit log, security queries | `admin_users`, `roles`, `permissions`, `role_permissions`, `admin_user_roles`, `refresh_tokens`, `admin_sessions`, `login_attempts`, `audit_logs`, `admin_invitations` |
| `overview` | Dashboard, analytics, realtime activity, health snapshot | `daily_metrics` |
| `people` | Users, KYC, creators, creator payouts | `users`, `user_profiles`, `user_status_history`, `kyc_verifications`, `creators`, `creator_payouts`, `creator_payout_items` |
| `finance` | Wallets, ledger, transactions, bills, withdrawals, gateways, revenue | `wallets`, `wallet_transactions`, `ledger_accounts`, `ledger_entries`, `holds`, `withdrawals`, `withdrawal_events`, `bill_payments`, `payment_gateways`, `gateway_events`, `revenue_daily`, `reconciliation_runs`, `fee_rules` |
| `studio` | Vocal Studio providers, models, pricing, generations, voice profiles, videos | `ai_providers`, `ai_models`, `vocal_studio_generations`, `generation_events`, `studio_presets`, `voice_profiles`, `usage_quotas`, `music_videos` |
| `mixhive` | DJs, bookings, live shows, battles, academy, marketplace, business, rescue | Mixhive tables |
| `library` | Tracks, albums, rights, playlists, distribution releases, royalties, takedowns | Library and distribution tables |
| `moderation` | Moderation cases, reports, actions, appeals | `moderation_cases`, `moderation_reports`, `moderation_actions` |
| `engagement` | Gifts, livestreams, messaging, contests, judges | Engagement tables |
| `operations` | Subscriptions, notifications, support, disputes | Operations tables |
| `reports` | 11 report views, CSV/PDF exports, scheduled emails | `report_definitions`, `report_exports`, `scheduled_reports` |
| `governance` | System settings, feature flags, security center, monitoring, error logs, incidents | `system_settings`, `security_events`, `ip_allowlist`, `alert_rules`, `error_issues`, `error_events`, `incidents`, `system_checks` |

`AdminSecurityService` in `iam` is the public query surface that `governance` uses for admin sessions and login attempts.

## Governance module (Phase 14)

Routes under `/api/v1/admin/governance`:

- `GET/PATCH settings`, `PATCH feature-flags/:key`, `POST settings/branding-asset`
- `GET security/overview`, `GET security/sessions`, `POST security/sessions/:id/revoke`, `GET security/login-attempts`
- `GET/POST/PATCH/DELETE security/ip-allowlist`, `PATCH security/2fa-policy`
- `GET monitoring`, `GET monitoring/queues/:queue/jobs`, `POST monitoring/queues/:queue/action`
- `POST/PATCH monitoring/incidents`
- `GET/PATCH errors/issues`, `GET errors/issues/:id`, `GET errors/events`
- `GET/POST/PATCH/DELETE errors/alert-rules`

Settings and security changes require step-up auth (`X-Step-Up-Token`) and a reason. Settings are cached in Redis under `vh:governance:settings` for 60 seconds and the cache is cleared on write. Every mutation is audited by the global IAM interceptor with before/after JSON and redacted secrets.

## Web console routes (Phase 14)

| Route | Component | Tabs |
|---|---|---|
| `/platform/settings` | `components/platform/Settings.tsx` | General, Branding, Localization, Feature Flags, Payments, Email & SMS, Storage, Maintenance |
| `/platform/security` | `components/platform/Security.tsx` | Overview, Sessions, Login Attempts, IP Allowlist, 2FA Policy |
| `/platform/monitoring` | `components/platform/Monitoring.tsx` | Overview, Services, Queues, Database, Redis, Incidents |
| `/platform/audit-logs` | `components/platform/AuditLogs.tsx` | All, Security, Finance, Content |
| `/platform/error-logs` | `components/platform/ErrorLogs.tsx` | Issues, Events, Alert Rules |

Existing routes: `/platform/reports` and the Phase 7–13 modules. Sidebar data comes from `packages/contracts/src/navigation.ts`.

## Queues and worker jobs

Queues are defined in `packages/contracts/src/queues.ts` and registered by the API producers and worker consumers. Scheduled jobs include `outbox.dispatch` sweep, `overview.rollups`, `analytics.rollups`, `governance.health-check`, `finance.reconciliation`, `finance.ledger-check`, report exports/schedules, notification send/retry, studio polling, distribution sync, Mixhive reminders and settlement. Failed jobs can be inspected, retried or drained from `/platform/monitoring?tab=queues`.

## Storage and assets

- S3 buckets: `vocalhive-public`, `vocalhive-media`, `vocalhive-private`, `vocalhive-exports`.
- Uploads use presigned URLs with MIME allow-lists and size limits (`platform/domain/storage-policy.ts`). Branding uploads use the public bucket.
- Private downloads use signed URLs that expire in 60–3600 seconds.
- Fonts, icons, logos and illustrations are local files; see `docs/assets.md` and `docs/assets-licenses.md`.
- Web fonts load with `next/font/local`. Emails and PDFs embed the local brand mark.

## Security and hardening

- Access token in httpOnly cookie (15 minutes); rotating refresh token in httpOnly cookie (30 days); double-submit CSRF cookie and `x-csrf-token` header on mutations.
- `CsrfGuard`, `AuthGuard` and `StepUpGuard` protect every admin route. Login lockout after 10 failures; separate login and step-up rate limits; generic admin bucket of 600 requests per minute per IP in `main.ts`.
- Security headers in Next.js and Nginx, including the section 8.7 CSP. HSTS is enabled when TLS is configured at Nginx.
- API body limit 2 MB; Nginx client limit 25 MB; presigned S3 uploads carry stricter per-bucket limits.
- Pino redacts tokens, cookies, passwords, API keys and ciphertext. Request URLs redact token query values.
- Integration URL settings reject credentials and local/private network hosts.
- Audit log is append-only: no update or delete endpoint.
- Dependency audit: `pnpm audit --prod` is a release check; see `docs/acceptance-checklist.md`.

## Observability

- Prometheus scrapes `/metrics` on API port 4000 and worker port 9464.
- Grafana dashboards: `api.json`, `infrastructure.json`, `jobs.json`, `finance.json`, provisioned by `infra/grafana/provisioning`.
- Alert rules in `infra/prometheus/alerts.yml`: scrape target down, API error rate, API p95 latency, worker memory, queue backlog, outbox lag, failed payouts.
- Worker gauge `withdrawals_failed_24h` backs the failed-payout alert.
- Web builds emit browser source maps (`productionBrowserSourceMaps: true`) for Sentry symbolication.

## Documentation set

- `README.md` — quick start and workspace commands
- `docs/architecture.md` — this file
- `docs/mobile-coverage.md` — generated coverage map from section 6
- `docs/runbook.md` — install, upgrade, backup, restore, secrets, Super Admin reset, queue drain, incidents
- `docs/assets.md`, `docs/assets-licenses.md` — local asset rules and licences
- `docs/openapi.json` — generated API document
- `docs/acceptance-checklist.md` — section 12 results

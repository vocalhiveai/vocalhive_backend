# VocalHive Operations Runbook

Use these commands from the repository root on the Docker host. Commands are written for Git Bash, Linux or macOS. On Windows PowerShell, use the matching `.ps1` install script or Git Bash.

## 1. Install on a clean machine

```bash
cp .env.example .env
./scripts/install.sh                  # production-style stack on HTTP_PORT (default 80)
# or
./scripts/install.sh --dev            # Postgres, Redis, MinIO and Mailpit for local development
```

The install script checks Node 22+, pnpm 9+ and Docker Compose v2. It generates strong secrets into `.env` when missing, starts the stack and waits for health checks. It prints the `/setup?token=...` URL and writes `.setup-token` (mode 0600, git-ignored).

Finish the 9-step web wizard at `http://localhost:3000/setup?token=<SETUP_TOKEN>`:

1. Requirements
2. General settings
3. Branding
4. Localization
5. Storage
6. Email
7. SMS
8. Admin account
9. Review and finish

After completion the setup endpoint returns `409` and no longer accepts the setup token.

## 2. Upgrade

```bash
git pull
docker compose build
docker compose up -d
docker compose exec api node apps/api/dist/scripts/export-openapi.js || true
```

The API runs database migrations on start-up through the shared migration runner. Check health before enabling traffic:

```bash
curl -fsS http://localhost/api/v1/admin/health
curl -fsS http://localhost/healthz
```

Roll back by checking out the previous release tag, rebuilding images and restoring the database backup taken before the upgrade (section 4).

## 3. Backup

PostgreSQL custom-format dump and Redis append-only snapshot:

```bash
./scripts/backup.sh
ls -lh backups/
```

The script saves `backups/postgres-<timestamp>.dump` and `backups/redis-<timestamp>.tar.gz`.

MinIO bucket data (uploaded media and branding):

```bash
docker run --rm \
  -v vocalhive_minio_data:/data \
  -v "$PWD/backups":/backup \
  alpine tar czf /backup/minio-$(date -u +%Y%m%dT%H%M%SZ).tar.gz -C /data .
```

Keep copies outside the host. Test a restore at least monthly.

## 4. Restore

Validate the dump first on a copy database (never overwrite production without a fresh backup):

```bash
./scripts/restore.sh backups/postgres-<timestamp>.dump vocalhive_restore
docker compose exec postgres psql -U "$POSTGRES_USER" -d vocalhive_restore -c "select count(*) from users;"
```

Promote the copy after review:

```bash
docker compose stop api worker
docker compose exec postgres dropdb -U "$POSTGRES_USER" --if-exists vocalhive
docker compose exec postgres createdb -U "$POSTGRES_USER" vocalhive
./scripts/restore.sh backups/postgres-<timestamp>.dump vocalhive
docker compose up -d api worker
```

Restore Redis and MinIO volumes:

```bash
docker compose stop redis minio
docker run --rm -v vocalhive_redis_data:/data -v "$PWD/backups":/backup alpine \
  sh -c "rm -rf /data/* && tar xzf /backup/redis-<timestamp>.tar.gz -C /data"
docker run --rm -v vocalhive_minio_data:/data -v "$PWD/backups":/backup alpine \
  sh -c "rm -rf /data/* && tar xzf /backup/minio-<timestamp>.tar.gz -C /data"
docker compose up -d redis minio api worker
```

After restore, verify `/api/v1/admin/health`, `/healthz`, one admin login and the dashboard. Run the ledger check from `/platform/monitoring` or wait for `finance.ledger-check`.

## 5. Rotate secrets

Do not commit `.env`. Back it up to a password manager, not to the repository.

| Secret | Rotation steps |
|---|---|
| `POSTGRES_PASSWORD` | `ALTER ROLE` in Postgres, update `.env`, `docker compose up -d postgres api worker` (connection URLs read from `.env`). |
| `REDIS_PASSWORD` | Update `.env`; restart `redis`, then `api` and `worker`. Active sessions stay in Postgres; rate-limit counters reset. |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | Generate new random values, update `.env`, restart `api`. Existing sessions become invalid; admins sign in again. |
| `ENCRYPTION_KEY` | Use the key-version support in `encrypted_secrets`; re-encrypt secrets with the admin console or a migration script before removing the old key. Do not just replace the key or stored provider keys become unreadable. |
| `SETUP_TOKEN` | Rotate after install; setup is locked, but remove the old token from `.env` and `.setup-token`. |
| Provider keys (Paystack, Mureka, SMTP) | Rotate in the provider dashboard, save in the admin console or `.env`, then run the provider/payment gateway test connection. |
| `SENTRY_DSN` | Update `.env`, restart API/worker and rebuild web if `NEXT_PUBLIC_SENTRY_DSN` changes. |

Generate values with `openssl rand -hex 32` or `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

## 6. Reset the Super Admin password

From the host with the API container running:

```bash
docker compose exec api node apps/api/dist/scripts/reset-password.js admin@example.com
```

Pass `--password '<new-strong-password>'` to set one non-interactively, or let the script prompt. The script uses the same password policy as the console: 12+ characters with upper, lower, number and symbol. It revokes active sessions for that admin. Audit the reset in `/platform/audit-logs`.

## 7. Queue drain and failed jobs

Use the console at `/platform/monitoring?tab=queues`:

1. Select a queue and view failed jobs.
2. **Retry** a failed job after fixing the cause.
3. **Drain failed jobs** only when the jobs are obsolete; this removes failed jobs and does not touch pending or active work.

From the CLI when Redis is reachable:

```bash
# Inspect queue counts with redis-cli inside the stack
docker compose exec redis redis-cli -a "$REDIS_PASSWORD" --no-auth-warning keys 'bull:*:failed'
```

If Redis is full or corrupt, stop API and worker, restore the Redis snapshot (section 4), then start them again. Outbox events are recovered from Postgres by the outbox sweep, so no queued work is lost permanently.

## 8. Incident response

1. **Detect:** Prometheus alert or `/platform/monitoring` shows a red service, queue backlog, outbox lag or incident. Check `/platform/error-logs` for the request ID and stack trace.
2. **Contain:** open an incident in `/platform/monitoring?tab=incidents` with severity `sev1`–`sev4`. Pause risky jobs by draining failed queues if needed. Suspend compromised admins and revoke their sessions in `/platform/security`.
3. **Diagnose:** check `docker compose ps`, `docker compose logs -f api worker nginx`, `/api/v1/admin/health`, `/metrics`, and the Grafana jobs/finance dashboards.
4. **Recover:** retry failed jobs, restore data if needed, confirm queue backlog and outbox lag return to normal, and verify login and money flows.
5. **Close:** set the incident to `resolved`, export the relevant audit log rows, and record follow-up actions. Check that secrets were not logged; Pino redacts credentials.

Emergency contacts and escalation owners are maintained outside the repository.

## 9. Common checks

```bash
docker compose ps
curl -fsS http://localhost/api/v1/admin/health
curl -fsS http://localhost/healthz
curl -fsS http://localhost/metrics | head
pnpm check
pnpm assets:audit
```

Grafana is available through Nginx at `/grafana/` from private networks only. Prometheus is internal only on the Docker network.

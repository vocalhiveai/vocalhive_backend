# syntax=docker/dockerfile:1
# VocalHive worker image (BullMQ workers, schedulers and the outbox dispatcher).
# Build from the repository root: docker build -f infra/docker/worker.Dockerfile -t vocalhive-worker .

FROM node:22-alpine AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH
# Keep this version equal to "packageManager" in package.json.
RUN npm install -g pnpm@10.31.0
WORKDIR /app

# Install from the committed lockfile only: pnpm fetch fills the store, then pnpm install runs offline.
FROM base AS build
COPY pnpm-lock.yaml ./
RUN pnpm fetch
COPY package.json pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/worker/package.json ./apps/worker/
COPY apps/web/package.json ./apps/web/
COPY packages/contracts/package.json ./packages/contracts/
COPY packages/ui/package.json ./packages/ui/
COPY packages/config/package.json ./packages/config/
COPY packages/db/package.json ./packages/db/
RUN pnpm install --offline --frozen-lockfile
COPY . .
# deploy --legacy needs registry metadata for workspace dependencies, so it runs with --prefer-offline
# (packages still come from the store filled by pnpm fetch; only small metadata files may be fetched).
RUN pnpm --filter @vocalhive/worker... build \
    && pnpm --filter @vocalhive/worker deploy --prod --legacy --prefer-offline /deploy \
    && mkdir -p /deploy/node_modules

# Runtime: non-root user, production dependencies only. No public port; metrics and health on 9464.
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /deploy/package.json ./package.json
COPY --from=build --chown=app:app /deploy/dist ./dist
COPY --from=build --chown=app:app /deploy/node_modules ./node_modules
USER app
EXPOSE 9464
CMD ["node", "dist/main.js"]

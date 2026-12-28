# syntax=docker/dockerfile:1
# VocalHive Super Admin web image (Next.js standalone output).
# Build from the repository root: docker build -f infra/docker/web.Dockerfile -t vocalhive-web .

FROM node:22-alpine AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH
# Keep this version equal to "packageManager" in package.json.
RUN npm install -g pnpm@10.31.0
WORKDIR /app

# Install from the committed lockfile only, then build the Next.js standalone output.
FROM base AS build
ENV NEXT_TELEMETRY_DISABLED=1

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

# NEXT_PUBLIC_* values are inlined at build time. Declare them after the dependency layers so a
# changed value does not invalidate the pnpm fetch and install cache.
ARG NEXT_PUBLIC_API_URL=/api/v1
ARG NEXT_PUBLIC_S3_PUBLIC_URL=http://localhost:9000/vocalhive-public
ARG NEXT_PUBLIC_SENTRY_DSN=
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_S3_PUBLIC_URL=$NEXT_PUBLIC_S3_PUBLIC_URL \
    NEXT_PUBLIC_SENTRY_DSN=$NEXT_PUBLIC_SENTRY_DSN

COPY . .
RUN pnpm --filter @vocalhive/web... build

# Runtime: non-root user, standalone server with the local fonts and assets copied in.
# Nothing is downloaded at container start.
FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /app/apps/web/.next/standalone ./
COPY --from=build --chown=app:app /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=app:app /app/apps/web/public ./apps/web/public
USER app
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

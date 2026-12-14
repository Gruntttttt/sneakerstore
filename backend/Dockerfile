# syntax=docker/dockerfile:1
#
# SneakerStore backend — P5 (Zhost 1 vCPU / 2 GB shared host)
#
# Targets (BuildKit builds the LAST stage when --target is omitted):
#   ci       builder with dev dependencies: lint, typecheck, vitest, seed (never deployed)
#   migrate  one-shot job: Prisma CLI + schema engine + migrations, non-root, no HEALTHCHECK
#   runner   API runtime WITHOUT Prisma CLI or migrations  <-- default, must stay the LAST stage
#
# Base image pinned by digest (same digest P4 measured). Bump it deliberately, then rebuild and retest.
ARG NODE_IMAGE=node:24-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8

FROM ${NODE_IMAGE} AS base
WORKDIR /app
# curl: Docker HEALTHCHECK (cheaper than spawning node every 15 s on 1 vCPU). openssl: Prisma engine detection.
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json tsconfig.json tsconfig.build.json ./
COPY prisma ./prisma
COPY src ./src
RUN npx prisma generate && npm run build

# Production dependencies, split by select.cjs into api/ (runtime) and tools/ (Prisma CLI for the job).
# The build fails if a dependency the API needs at runtime was not selected.
FROM base AS prod-deps
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --omit=dev && npx prisma generate
COPY select.cjs ./
RUN node select.cjs \
  && test -f api/node_modules/.prisma/client/index.js \
  && test -f api/node_modules/@node-rs/argon2/package.json \
  && test -d api/node_modules/sharp \
  && test -d api/node_modules/nodemailer \
  && test -d api/node_modules/@inquirer/prompts \
  && test -f tools/node_modules/prisma/build/index.js

FROM builder AS code
RUN find dist -name '*.map' -delete

# CI/QA image only: devDependencies, sources, tests and seed. Never pushed as a runtime image.
FROM builder AS ci
COPY eslint.config.mjs vitest.config.ts ./
ENV NODE_ENV=test
CMD ["npm", "test"]

# Shared runtime layers for "migrate" and "runner".
FROM base AS runtime-base
ARG APP_VERSION=production
ENV NODE_ENV=production \
    PORT=4000 \
    HOST=0.0.0.0 \
    APP_VERSION=${APP_VERSION} \
    NODE_OPTIONS="--max-old-space-size=144" \
    UPLOAD_DIR="/app/uploads"
COPY --chmod=0755 docker-entrypoint.sh /usr/local/bin/sneakerstore-entrypoint
COPY --from=prod-deps /app/api/node_modules ./node_modules
COPY --from=code /app/dist ./dist
COPY package.json ./
RUN mkdir -p /app/uploads && chown node:node /app/uploads
ENTRYPOINT ["/usr/local/bin/sneakerstore-entrypoint"]

FROM runtime-base AS migrate
COPY --from=prod-deps /app/tools/node_modules ./node_modules
COPY prisma/schema.prisma ./prisma/schema.prisma
COPY prisma/migrations/ ./prisma/migrations/
ENV PRISMA_QUERY_ENGINE_LIBRARY=/app/node_modules/.prisma/client/libquery_engine-debian-openssl-3.0.x.so.node \
    PRISMA_SCHEMA_ENGINE_BINARY=/app/node_modules/@prisma/engines/schema-engine-debian-openssl-3.0.x \
    PRISMA_HIDE_UPDATE_MESSAGE=1 \
    CHECKPOINT_DISABLE=1 \
    NODE_OPTIONS="--max-old-space-size=128"
USER node
HEALTHCHECK NONE
LABEL org.opencontainers.image.title="sneakerstore-backend-migrate"
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]

# ---- Default target: keep this stage LAST ----
FROM runtime-base AS runner
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD curl -fsS --max-time 4 http://127.0.0.1:4000/api/health/live || exit 1
LABEL org.opencontainers.image.title="sneakerstore-backend"
CMD ["node", "dist/index.js"]

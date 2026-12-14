# syntax=docker/dockerfile:1
#
# SneakerStore frontend (Next.js standalone) — P5
# Single runtime target "runner" (last stage = default target).
ARG NODE_IMAGE=node:24-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8

FROM ${NODE_IMAGE} AS base
WORKDIR /app
RUN apt-get update -y && apt-get install -y --no-install-recommends ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

FROM base AS builder
ARG NEXT_PUBLIC_APP_URL=http://localhost:3000
ARG BACKEND_INTERNAL_URL=http://backend:4000
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL} \
    BACKEND_INTERNAL_URL=${BACKEND_INTERNAL_URL}

COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build \
  && find .next/standalone .next/static -name '*.map' -delete \
  && rm -rf .next/standalone/node_modules/@img/*linuxmusl-x64

# ---- Default target: keep this stage LAST ----
FROM base AS runner
ARG APP_VERSION=production
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    APP_VERSION=${APP_VERSION} \
    NODE_OPTIONS="--max-old-space-size=128"

COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static

USER node
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD curl -fsS --max-time 4 http://127.0.0.1:3000/frontend-health || exit 1

LABEL org.opencontainers.image.title="sneakerstore-frontend"
CMD ["node", "server.js"]

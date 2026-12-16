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

# ---- sharp for x86-64-v1 -----------------------------------------------------------------------------
# sharp's prebuilt linux-x64 binaries (and its wasm32 fallback, which needs Wasm SIMD = SSE4.1) require
# x86-64-v2. The Zhost VPS CPU ("Common KVM processor", QEMU kvm64) has no popcnt/ssse3/sse4, so libvips
# and sharp are built from source for the x86-64 baseline. Codecs are Debian bookworm packages (built for
# the same baseline, security updates on every image rebuild). sharp loads src/build/Release first; its CPU
# check for the prebuilt package is not touched, the prebuilt packages are removed from the runtime.
FROM base AS vips-build
ARG VIPS_VERSION=8.18.8
# GitHub release asset digest of vips-8.18.8.tar.xz (equals the release's .sha256sum file)
ARG VIPS_SHA256=7871fc98498d90879d866b7de46cb52209dc859de7662dd6f596e7b0ff95014b
ENV X64V1_CFLAGS="-march=x86-64 -mtune=generic -fstack-protector-strong -D_FORTIFY_SOURCE=2" \
    X64V1_LDFLAGS="-Wl,-z,relro,-z,now"
RUN apt-get update -y && apt-get install -y --no-install-recommends \
      build-essential meson ninja-build pkg-config python3 xz-utils \
      libglib2.0-dev libexpat1-dev zlib1g-dev libjpeg62-turbo-dev libpng-dev libspng-dev libwebp-dev \
      libexif-dev liblcms2-dev \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /src
RUN curl -fsSL -o vips.tar.xz "https://github.com/libvips/libvips/releases/download/v${VIPS_VERSION}/vips-${VIPS_VERSION}.tar.xz" \
  && echo "${VIPS_SHA256}  vips.tar.xz" | sha256sum -c - \
  && tar -xf vips.tar.xz \
  && cd "vips-${VIPS_VERSION}" \
  && CFLAGS="$X64V1_CFLAGS" CXXFLAGS="$X64V1_CFLAGS" LDFLAGS="$X64V1_LDFLAGS" \
     meson setup build --prefix=/usr/local --libdir=lib --buildtype=release -Dauto_features=disabled \
       -Dmodules=disabled -Dintrospection=disabled -Ddeprecated=false -Dexamples=false -Dcplusplus=true \
       -Djpeg=enabled -Dpng=enabled -Dspng=enabled -Dwebp=enabled -Dexif=enabled -Dlcms=enabled -Dzlib=enabled \
  && meson compile -C build \
  && meson install -C build \
  && ldconfig \
  && mkdir -p /out/lib \
  && cp -a /usr/local/lib/libvips.so.* /usr/local/lib/libvips-cpp.so.* /out/lib/

FROM vips-build AS sharp-build
WORKDIR /app
COPY package.json package-lock.json ./
# node-gyp: the copy bundled with npm in the pinned Node image; headers: the image's own (no download).
RUN npm ci --ignore-scripts --no-audit --no-fund \
  && cd node_modules/sharp \
  && CFLAGS="$X64V1_CFLAGS" CXXFLAGS="$X64V1_CFLAGS" LDFLAGS="$X64V1_LDFLAGS" \
     SHARP_FORCE_GLOBAL_LIBVIPS=1 NODE_PATH=/usr/local/lib/node_modules/npm/node_modules \
     npm_config_nodedir=/usr/local npm run build \
  && test -f src/build/Release/sharp-linux-x64-0.35.6.node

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
COPY --from=sharp-build /app/node_modules/sharp/src/build/Release/sharp-linux-x64-0.35.6.node /tmp/sharp-x64v1.node
RUN node select.cjs \
  && test -f api/node_modules/.prisma/client/index.js \
  && test -f api/node_modules/@node-rs/argon2/package.json \
  && test -d api/node_modules/sharp \
  && test -d api/node_modules/nodemailer \
  && test -d api/node_modules/@inquirer/prompts \
  && test -f tools/node_modules/prisma/build/index.js \
  && rm -rf api/node_modules/@img/sharp-linux-x64 api/node_modules/@img/sharp-libvips-linux-x64 \
  && install -D -m 0644 /tmp/sharp-x64v1.node api/node_modules/sharp/src/build/Release/sharp-linux-x64-0.35.6.node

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
# Runtime libraries of the source-built libvips (Debian bookworm, x86-64 baseline).
RUN apt-get update -y && apt-get install -y --no-install-recommends \
      libglib2.0-0 libexpat1 zlib1g libjpeg62-turbo libpng16-16 libspng0 libwebp7 libwebpmux3 libwebpdemux2 \
      libexif12 liblcms2-2 \
  && rm -rf /var/lib/apt/lists/*
COPY --from=vips-build /out/lib/ /usr/local/lib/
RUN ldconfig
COPY --chmod=0755 docker-entrypoint.sh /usr/local/bin/sneakerstore-entrypoint
COPY --from=prod-deps /app/api/node_modules ./node_modules
COPY --from=code /app/dist ./dist
COPY package.json ./
# Fail the build unless sharp loads the source-built binding against libvips 8.18.8 with every library found.
RUN ! ldd node_modules/sharp/src/build/Release/sharp-linux-x64-0.35.6.node /usr/local/lib/libvips-cpp.so.* | grep -q 'not found' \
  && node -e 'const s=require("sharp"),m=require("fs").readFileSync("/proc/self/maps","utf8");if(s.versions.vips!=="8.18.8"||!m.includes("sharp/src/build/Release/sharp-linux-x64")||!m.includes("/usr/local/lib/libvips"))process.exit(1)'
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

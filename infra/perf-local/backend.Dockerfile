ARG NODE_IMAGE=node:24-bookworm-slim
FROM ${NODE_IMAGE} AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl curl && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
COPY prisma prisma
FROM base AS build
RUN npm ci && npx prisma generate
COPY tsconfig*.json ./
COPY src src
RUN npm run build && npm prune --omit=dev
FROM base
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
USER node
CMD ["node", "dist/index.js"]

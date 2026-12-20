# syntax=docker/dockerfile:1
FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY index.html admin.html tsconfig.json vite.config.ts PLAYER_NEWS.md ./
COPY src ./src
COPY shared ./shared
COPY public ./public
RUN pnpm build

FROM node:22-alpine
ENV NODE_ENV=production PORT=8080 DB_PATH=/data/scores.db
WORKDIR /app
COPY package.json ./
COPY server ./server
# The server imports the scoring rules shared with the client.
COPY shared ./shared
COPY --from=build /app/dist ./dist
# /data holds the SQLite file; the unprivileged node user must own it so a fresh volume is writable.
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
CMD ["node", "server/index.mjs"]

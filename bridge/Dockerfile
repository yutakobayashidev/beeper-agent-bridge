FROM node:24-slim AS build
WORKDIR /app
RUN corepack enable pnpm
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# `prepare` installs git hooks, which a container has no use for; build native modules explicitly.
RUN pnpm install --frozen-lockfile --ignore-scripts && pnpm rebuild better-sqlite3
COPY tsconfig.json vite.config.ts ./
COPY src ./src
RUN pnpm build && pnpm prune --prod --ignore-scripts

FROM node:24-slim
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY drizzle ./drizzle
ENV NODE_ENV=production \
    BRIDGE_MIGRATIONS_DIR=/app/drizzle \
    BRIDGE_DB_PATH=/data/bridge.sqlite \
    BRIDGE_LISTEN=0.0.0.0:8787
# A checkout made with umask 077 has owner-only files; the node user only needs to read them.
RUN chmod -R a+rX /app && mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8787
CMD ["node", "dist/main.mjs"]

FROM node:24-slim
WORKDIR /app
RUN corepack enable pnpm
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# `prepare` installs git hooks, which a container has no use for; build native modules explicitly.
RUN pnpm install --frozen-lockfile --ignore-scripts && pnpm rebuild better-sqlite3
COPY tsconfig.json vite.config.ts ./
COPY drizzle ./drizzle
COPY src ./src
CMD ["pnpm", "start"]

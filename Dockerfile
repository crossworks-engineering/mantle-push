# mantle-push — small Bun service. Bun runs the TS directly, so there's no
# build step. The Bun version is the one `packageManager` names.
FROM oven/bun:1.5.0-alpine

WORKDIR /app
ENV NODE_ENV=production

# Install deps first for layer caching.
COPY package.json bun.lock bunfig.toml ./
RUN bun install --production --frozen-lockfile

COPY . .

EXPOSE 8787
# Override the command in compose to run migrations first. The environment comes
# from compose alone, never from a stray .env file.
CMD ["bun", "--no-env-file", "src/index.ts"]

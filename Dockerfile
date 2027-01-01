# mantle-push — small Node service. Runs TS directly via Node's native type
# stripping (Node >= 22.6), so there's no build step.
FROM node:26-alpine

WORKDIR /app
ENV NODE_ENV=production

# Install deps first for layer caching.
COPY package.json pnpm-lock.yaml* ./
# pnpm at the version `packageManager` names. Node has no corepack since 25.
RUN npm install -g "$(node -p "require('./package.json').packageManager")"
RUN pnpm install --prod --frozen-lockfile || pnpm install --prod

COPY . .

EXPOSE 8787
# Strip TS types at runtime (no emit). Override the command in compose to run
# migrations first.
CMD ["node", "src/index.ts"]

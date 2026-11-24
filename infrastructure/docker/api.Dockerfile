# syntax=docker/dockerfile:1
FROM node:24-alpine AS base
RUN corepack enable
WORKDIR /repo

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm --filter @erp/api exec prisma generate \
 && pnpm --filter @erp/api build \
 && pnpm --filter @erp/api deploy --prod --legacy /out \
 && cp -r apps/api/dist /out/dist

# One-shot migration runner: needs the Prisma CLI (dev dependency), so it uses the full build stage.
FROM build AS migrate
WORKDIR /repo/apps/api
CMD ["./node_modules/.bin/prisma", "migrate", "deploy"]

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out .
USER node
EXPOSE 3001
CMD ["node", "dist/main.js"]

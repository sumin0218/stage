FROM node:22-bookworm-slim AS build
WORKDIR /stage
RUN npm install --global pnpm@10.32.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
RUN pnpm --filter @stage/api install --frozen-lockfile
COPY apps/api/ apps/api/
RUN pnpm build:api && pnpm --filter @stage/api deploy --legacy --prod /out

FROM node:22-bookworm-slim
WORKDIR /app
COPY --from=build --chown=node:node /out/ ./
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
USER node
EXPOSE 8080
CMD ["node","dist/main.js"]

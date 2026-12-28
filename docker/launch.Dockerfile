FROM node:22-alpine AS builder
WORKDIR /workspace/scripts

COPY scripts/package.json scripts/package-lock.json ./
RUN npm ci

COPY scripts/tsconfig.json ./
COPY scripts/src ./src
RUN npx tsc

FROM node:22-alpine AS runtime
WORKDIR /workspace/scripts

COPY scripts/package.json scripts/package-lock.json ./
RUN npm ci --omit=dev
COPY --from=builder /workspace/scripts/dist ./dist

ENV NODE_ENV=production
ENV RUNTIME_DIR=/workspace/.runtime

ENTRYPOINT ["node", "dist/cli/docker-launch.js"]

# Research worker: one esbuild bundle on a small Node image.
# Build context is the repo root: docker build -f worker/Dockerfile .

FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json ./
COPY lib/ ./lib/
COPY worker/ ./worker/
RUN npm run build:worker

FROM node:22-alpine
WORKDIR /app
COPY --from=builder /app/dist/worker.cjs ./worker.cjs
USER node
CMD ["node", "worker.cjs"]

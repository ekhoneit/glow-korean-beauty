# Glow API server (Express + Prisma) - production image without dev tools
# Dokploy: Build Type = Dockerfile, Docker File = glow-server/Dockerfile, Docker Context Path = glow-server
# All env vars (DATABASE_URL, etc.) stay in Dokploy's normal Environment tab: they are read at runtime.

# 1) Install all deps (postinstall runs "prisma generate"), then drop dev-only packages
FROM node:22-alpine AS deps
RUN apk add --no-cache openssl
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund && npm prune --omit=dev

# 2) Run
FROM node:22-alpine AS run
RUN apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production \
    PORT=5000
COPY --from=deps /app/node_modules ./node_modules
COPY . .
EXPOSE 5000
CMD ["node", "src/index.js"]

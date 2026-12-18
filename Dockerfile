# ==============================================================
# Multi-stage Dockerfile for JapJong System
# Targets:
#   - api (default): NestJS Backend Service
#   - web:           Next.js Frontend Service
# ==============================================================

# ----------------- Base Image -----------------
FROM node:22-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN apk add --no-cache libc6-compat openssl
RUN corepack enable && corepack prepare pnpm@12.4.2 --activate
WORKDIR /app

# ----------------- Dependencies -----------------
FROM base AS dependencies
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/

RUN pnpm install --frozen-lockfile

# ----------------- Shared Builder -----------------
FROM dependencies AS builder-base
WORKDIR /app
COPY . .
RUN pnpm build:shared

# ----------------- API Builder -----------------
FROM builder-base AS builder-api
RUN pnpm --filter @japjong/api prisma:generate
RUN pnpm --filter @japjong/api build

# ----------------- Web Builder -----------------
FROM builder-base AS builder-web
ARG API_ORIGIN=http://api:4020
ARG NEXT_PUBLIC_API_URL=
ARG NEXT_PUBLIC_DEMO=false
ARG NEXT_PUBLIC_REGISTRATION_OPEN=true
ENV API_ORIGIN=$API_ORIGIN
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_DEMO=$NEXT_PUBLIC_DEMO
ENV NEXT_PUBLIC_REGISTRATION_OPEN=$NEXT_PUBLIC_REGISTRATION_OPEN
RUN pnpm --filter @japjong/web build

# ----------------- Web Runner -----------------
FROM base AS web
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3020

COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=dependencies /app/apps/web/node_modules ./apps/web/node_modules
COPY --from=builder-web /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder-web /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder-web /app/apps/web/.next ./apps/web/.next
COPY --from=builder-web /app/apps/web/public ./apps/web/public
COPY --from=builder-web /app/apps/web/package.json ./apps/web/package.json
COPY --from=builder-web /app/apps/web/next.config.mjs ./apps/web/next.config.mjs

EXPOSE 3020
WORKDIR /app/apps/web
CMD ["node_modules/.bin/next", "start", "-p", "3020"]

# ----------------- API Runner (Default Final Stage) -----------------
FROM base AS api
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4020

# Copy workspace manifest and modules so both node and pnpm commands succeed
COPY --from=builder-api /app/package.json ./package.json
COPY --from=builder-api /app/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=builder-api /app/node_modules ./node_modules
COPY --from=builder-api /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=builder-api /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder-api /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder-api /app/apps/api/dist ./apps/api/dist
COPY --from=builder-api /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder-api /app/apps/api/prisma ./apps/api/prisma
COPY --from=builder-api /app/apps/api/assets ./apps/api/assets

# Allow node dist/main.js to work seamlessly from either /app or /app/apps/api
RUN ln -s /app/apps/api/dist /app/dist

EXPOSE 4020
WORKDIR /app/apps/api
CMD ["node", "dist/main.js"]

# syntax=docker/dockerfile:1
# ── build stage ──────────────────────────────────────────────────────
FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
# package*.json 이 바뀌어 이 레이어가 다시 돌 때도 내려받은 패키지(~/.npm)는 캐시 마운트로 재사용한다.
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . .
# NEXT_PUBLIC_* 는 빌드 시점에 브라우저 번들에 박힌다. compose 가 build arg 로 넘긴다.
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_TOSS_CLIENT_KEY
ENV NEXT_PUBLIC_TOSS_CLIENT_KEY=$NEXT_PUBLIC_TOSS_CLIENT_KEY
# Next 의 증분 빌드 캐시(.next/cache)를 빌드 간에 보존한다. 마운트라 이미지에는 들어가지 않는다(실행에는 불필요).
RUN --mount=type=cache,target=/app/.next/cache npm run build

# ── run stage ────────────────────────────────────────────────────────
FROM node:20-alpine AS run
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/package*.json ./
COPY --from=build /app/node_modules ./node_modules
EXPOSE 3000
CMD ["npm", "start"]

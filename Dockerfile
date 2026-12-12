FROM ghcr.io/pnpm/pnpm:12.28.0-alpine AS pnpm

FROM node:26-alpine AS base

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME/bin:$PATH"

COPY --from=pnpm /opt/pnpm /opt/pnpm
RUN ln -s /opt/pnpm/pnpm /usr/local/bin/pnpm

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

FROM base AS builder

RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

COPY tsconfig.json ./
COPY src src

RUN pnpm run build

FROM base AS prod-deps

RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --prod

FROM zenika/alpine-chrome:with-puppeteer-xvfb AS runner

# hadolint ignore=DL3002,DL3066
USER root

# hadolint ignore=DL3018
RUN apk upgrade --no-cache --available && \
  apk update && \
  apk add --no-cache \
  x11vnc \
  && \
  apk add --update --no-cache tzdata && \
  cp /usr/share/zoneinfo/Asia/Tokyo /etc/localtime && \
  echo "Asia/Tokyo" > /etc/timezone && \
  apk del tzdata

WORKDIR /app

COPY --from=prod-deps /app/package.json ./package.json
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist

COPY entrypoint.sh .
RUN chmod +x entrypoint.sh

COPY template.html .

ENV NODE_ENV=production
ENV TZ=Asia/Tokyo
ENV DISPLAY=:99
ENV SEARCH_WORD_PATH=/data/searches.json
ENV LOG_DIR=/data/logs/

ENTRYPOINT ["tini", "--"]
CMD ["/app/entrypoint.sh"]

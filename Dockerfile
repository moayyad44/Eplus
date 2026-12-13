# EmergencyPlus — single image: API + built web app served from the same origin.
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY server/package.json server/package.json
COPY web/package.json web/package.json
# The npm download cache is kept between updates, so only new or changed libraries are downloaded.
RUN --mount=type=cache,target=/root/.npm npm ci --prefer-offline --no-audit --no-fund
COPY . .
# Compile without re-running the full type check: the code is type-checked (and tested) before every change is
# published, and on a clinic PC that check took most of the update time and memory. Same output, much faster.
# 1 GB is enough for the build (checked); a higher cap let it eat the memory Docker needs and Docker itself stopped.
RUN NODE_OPTIONS=--max-old-space-size=1024 npm run build:docker

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/server/package.json server/package.json
COPY --from=build /app/web/package.json web/package.json
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/server/prisma server/prisma
COPY --from=build /app/server/src server/src
COPY --from=build /app/web/dist web/dist
COPY docker/entrypoint.sh /app/docker/entrypoint.sh
RUN mkdir -p /data/uploads
WORKDIR /app/server
EXPOSE 4000
# Applies pending migrations, syncs permissions/base configuration, then starts (see docker/entrypoint.sh).
CMD ["sh", "/app/docker/entrypoint.sh"]

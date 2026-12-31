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
# update.bat puts the version GitHub already built (for exactly this source) in ./prebuilt: then nothing is built
# here, which on a 4 GB clinic PC took 10–20 minutes. Without it, the app is compiled here as before.
# (Compiled without repeating the type check: the code is checked before every change is published.)
RUN if [ -f prebuilt/STAMP ] && [ -f prebuilt/server-dist/index.js ] && [ -f prebuilt/web-dist/index.html ]; then \
      echo "==> Using the version already built on GitHub" && \
      cp -r prebuilt/server-dist server/dist && cp -r prebuilt/web-dist web/dist && cd server && npx prisma generate; \
    else \
      echo "==> Building here" && NODE_OPTIONS=--max-old-space-size=1024 npm run build:docker; \
    fi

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

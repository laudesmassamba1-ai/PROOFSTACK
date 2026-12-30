# ─────────────────────────────────────────────────────────────────────────────
# ProofCore — un seul conteneur, un seul port.
#
# Étape 1 (build) : pnpm installe le workspace, Vite construit le web, tsc
# compile l'API. Étape 2 (runtime) : Node + Chromium uniquement — FLOW
# pilotera /usr/bin/chromium via l'auto-détection de l'adaptateur navigateur
# (PROOFCORE_CHROMIUM / CHROME_PATH / chemins système connus).
#
# Une seule étape de build plutôt qu'un calque « deps » fragmenté : le
# workspace declare des globs multiples (packages/*, packages/modules/*,
# packages/adapters/*, apps/*, tooling/*) — recopier chaque manifeste à la
# main finirait par en oublier un. Le coût est un cache de build moins
# récompensé ; la correction, elle, est garantie.
# ─────────────────────────────────────────────────────────────────────────────

FROM node:22-bookworm-slim AS build
RUN corepack enable
WORKDIR /app
COPY . .
# Paddle.js is configured at build time: `paddleConfig` refuses to guess the environment
# from the token, so the live environment and public client-side token must be injected
# here. The API key and webhook secret are runtime-only secrets and never build args.
ARG VITE_PADDLE_ENVIRONMENT
ARG VITE_PADDLE_CLIENT_TOKEN
ENV VITE_PADDLE_ENVIRONMENT=${VITE_PADDLE_ENVIRONMENT} \
    VITE_PADDLE_CLIENT_TOKEN=${VITE_PADDLE_CLIENT_TOKEN}
# Le lockfile fait foi : --frozen-lockfile refuse toute dérive silencieuse.
RUN pnpm install --frozen-lockfile \
  && pnpm build:packages \
  && pnpm --filter @proofcore/web build \
  && pnpm --filter @proofcore/api build:node

FROM node:22-bookworm-slim AS runtime
# Chromium : requis par FLOW (scénarios navigateur). `--no-install-recommends`
# garde l'image raisonnable ; les polices évitent des rendus de texte vides
# dans les captures.
RUN apt-get update \
  && apt-get install -y --no-install-recommends chromium fonts-dejavu-core tini \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production \
    PROOFCORE_CHROMIUM=/usr/bin/chromium \
    PORT=3000 \
    HOST=0.0.0.0 \
    DATA_PATH=/data/proofcore.db \
    WEB_DIST=/app/apps/web/dist

COPY --from=build --chown=node:node /app/node_modules ./node_modules
# pnpm lie les dépendances par paquet : sans ce dossier, dist/server.js ne
# résout ni @hono/node-server ni les paquets workspace (@proofcore/*).
# Les liens symboliques sont relatifs — le store racine et packages/ sont
# copiés au même endroit, donc ils restent valides.
COPY --from=build --chown=node:node /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build --chown=node:node /app/apps/api/dist ./apps/api/dist
# Les migrations SQL sont lues au démarrage depuis dist/db/../../migrations :
# sans ce dossier, le serveur plante avant d'écouter.
COPY --from=build --chown=node:node /app/apps/api/migrations ./apps/api/migrations
COPY --from=build --chown=node:node /app/apps/api/package.json ./apps/api/package.json
COPY --from=build --chown=node:node /app/apps/web/dist ./apps/web/dist
COPY --from=build --chown=node:node /app/packages ./packages

# SQLite + uploads vivent dans un volume : le conteneur peut être recréé
# sans perdre une seule donnée.
# Les fichiers arrivent déjà au bon propriétaire : un `chown -R /app` ici recopiait toute
# l'application dans une couche de plus et doublait l'image.
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# tini : le PID 1 reçoit et relaie SIGTERM — arrêts propres, pas de zombies.
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "--experimental-sqlite", "apps/api/dist/server.js"]

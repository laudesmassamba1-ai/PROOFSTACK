#!/usr/bin/env bash
# Applique les leviers de capacité gratuits sur le VPS, en refusant d'aller plus
# loin si une étape échoue. Chaque étape vérifie son effet au lieu de supposer.
#
# Usage (sur le VPS, depuis /opt/proofcore/app après un git pull) :
#   sudo ./deploy/apply-capacity-tuning.sh
#
# Prérequis : les fichiers versionnés à jour à côté de ce script.
# Retour arrière : /root/*.bak.<stamp> créés à chaque exécution.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
fail() { printf '\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }
ok()   { printf '\033[32m✓ %s\033[0m\n' "$*"; }

[ "$(id -u)" -eq 0 ] || fail "à exécuter en root (une seule fois)"
for f in deploy/nginx/nginx.conf deploy/nginx/snippets/proofcore-ops.conf docker-compose.yml; do
  [ -f "$REPO_DIR/$f" ] || fail "fichier manquant : $REPO_DIR/$f"
done

say "1/6 Sauvegardes"
cp /etc/nginx/nginx.conf                  "/root/nginx.conf.bak.$STAMP"
cp /etc/nginx/snippets/proofcore-ops.conf "/root/proofcore-ops.conf.bak.$STAMP"
[ -f /opt/proofcore/app/docker-compose.yml ] \
  && cp /opt/proofcore/app/docker-compose.yml "/root/docker-compose.yml.bak.$STAMP"
ok "sauvegardes .bak.$STAMP"

say "2/6 Copie des configurations"
cp "$REPO_DIR/deploy/nginx/nginx.conf"                  /etc/nginx/nginx.conf
cp "$REPO_DIR/deploy/nginx/snippets/proofcore-ops.conf" /etc/nginx/snippets/proofcore-ops.conf
ok "fichiers copiés"

say "3/6 Validation nginx (obligatoire avant tout rechargement)"
if ! nginx -t; then
  cp "/root/nginx.conf.bak.$STAMP"                  /etc/nginx/nginx.conf
  cp "/root/proofcore-ops.conf.bak.$STAMP"          /etc/nginx/snippets/proofcore-ops.conf
  fail "nginx -t a échoué : configurations précédentes restaurées, rien n'a bougé"
fi
ok "syntaxe valide"

say "4/6 Rechargement à chaud (aucune coupure)"
systemctl reload nginx
sleep 1
systemctl is-active --quiet nginx || fail "nginx n'est pas actif après reload"
ok "nginx rechargé et actif"

say "5/6 Application de la limite mémoire du conteneur"
if [ -f /opt/proofcore/app/docker-compose.yml ]; then
  cp "$REPO_DIR/docker-compose.yml" /opt/proofcore/app/docker-compose.yml
  ( cd /opt/proofcore/app \
      && docker compose --env-file /opt/proofcore/secrets.env up -d app )
  ok "conteneur recréé"
else
  printf '⚠ /opt/proofcore/app absent — étape mémoire sautée\n'
fi

say "6/6 Vérifications d'effet (pas de supposition)"
printf '  Cache-Control HTML : '
curl -sSI -H 'Host: proofcore.online' http://127.0.0.1/ | grep -i '^cache-control' | tr -d '\r' || true
printf '  keepalive upstream : '
grep -oE 'keepalive [0-9]+;' /etc/nginx/nginx.conf | head -1
printf '  mémoire conteneur  : '
docker inspect proofcore-app --format '{{.HostConfig.Memory}} octets' 2>/dev/null || echo 'conteneur absent'
printf '  site               : '
curl -sS -o /dev/null -w '%{http_code}\n' -H 'Host: proofcore.online' http://127.0.0.1/

say "Terminé"
cat <<EOF
Vérifiez à la main, depuis l'extérieur :
  curl -sSI https://proofcore.online/ | grep -i cache-control   # attendu : s-maxage=60
  curl -sI  https://proofcore.online/ | grep -i x-cache-status   # MISS puis HIT

Retour arrière si besoin :
  cp /root/nginx.conf.bak.$STAMP /etc/nginx/nginx.conf
  cp /root/proofcore-ops.conf.bak.$STAMP /etc/nginx/snippets/proofcore-ops.conf
  nginx -t && systemctl reload nginx
EOF

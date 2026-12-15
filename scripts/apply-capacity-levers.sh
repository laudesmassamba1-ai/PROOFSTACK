#!/usr/bin/env bash
# Applique les leviers de capacité gratuits au VPS de production.
#
# Ce script existe parce que les leviers ont été écrits et VALIDÉS localement
# (nginx -t réussi avec le binaire 1.28.3, celui de la production) mais ne
# pouvaient pas être poussés par l'agent. Il rend l'opération réversible et
# vérifiable, au lieu d'une suite de `scp` tapée à la main.
#
# Usage, depuis la racine du dépôt, sur une machine qui a la clé SSH :
#   ./scripts/apply-capacity-levers.sh            # applique
#   ./scripts/apply-capacity-levers.sh --dry-run  # montre seulement
#
# Idempotent : ré-exécutable sans effet de bord. `nginx -t` échoue -> rien
# n'est rechargé et le script s'arrête avant d'avoir touché la production.

set -euo pipefail

HOST="${PROOFCORE_HOST:-root@104.237.11.45}"
APP_DIR="${PROOFCORE_APP_DIR:-/opt/proofcore/app}"
SECRETS="${PROOFCORE_SECRETS:-/opt/proofcore/secrets.env}"
DRY_RUN=0
[ "${1:-}" = "--dry-run" ] && DRY_RUN=1

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"

say() { printf '\n\033[1m== %s ==\033[0m\n' "$*"; }

say "1/6 Vérification des fichiers locaux"
for f in deploy/nginx/nginx.conf deploy/nginx/snippets/proofcore-ops.conf docker-compose.yml; do
  [ -f "$ROOT/$f" ] || { echo "manquant: $f"; exit 1; }
  echo "  ok  $f"
done

say "2/6 Envoi vers $HOST (staging /tmp, rien n'est écrasé)"
if [ "$DRY_RUN" = "1" ]; then
  echo "  [dry-run] scp des 3 fichiers"
else
  scp -q "$ROOT/deploy/nginx/nginx.conf"                  "$HOST:/tmp/pc-nginx.conf"
  scp -q "$ROOT/deploy/nginx/snippets/proofcore-ops.conf" "$HOST:/tmp/pc-ops.conf"
  scp -q "$ROOT/docker-compose.yml"                       "$HOST:/tmp/pc-compose.yml"
fi

say "3/6 Sauvegarde de la configuration en production"
if [ "$DRY_RUN" = "1" ]; then
  echo "  [dry-run] sauvegarde des 3 fichiers vers /root/*.bak.$STAMP"
else
ssh "$HOST" "set -e
  cp /etc/nginx/nginx.conf                  /root/nginx.conf.bak.$STAMP
  cp /etc/nginx/snippets/proofcore-ops.conf /root/proofcore-ops.conf.bak.$STAMP
  cp $APP_DIR/docker-compose.yml            /root/docker-compose.yml.bak.$STAMP
  echo '  sauvegardes: /root/*.bak.$STAMP'"
fi

say "4/6 nginx -t AVANT d'installer (le staging est testé sur place)"
if [ "$DRY_RUN" = "1" ]; then
  echo "  [dry-run] nginx -t sur une arborescence jetable"
else
ssh "$HOST" "set -e
  cp /tmp/pc-nginx.conf /etc/nginx/nginx.conf.candidate
  cp /tmp/pc-ops.conf   /etc/nginx/snippets/proofcore-ops.conf.candidate
  # On teste la config candidate sans toucher aux fichiers actifs :
  # nginx -c exige un chemin complet, on assemble une arborescence jetable.
  rm -rf /tmp/ngxc && mkdir -p /tmp/ngxc/snippets /tmp/ngxc/sites-enabled
  cp /etc/nginx/nginx.conf.candidate /tmp/ngxc/nginx.conf
  cp /etc/nginx/snippets/proofcore-ops.conf.candidate /tmp/ngxc/snippets/proofcore-ops.conf
  cp -r /etc/nginx/sites-enabled/* /tmp/ngxc/sites-enabled/
  cp -r /etc/nginx/modules-enabled /tmp/ngxc/
  cp /etc/nginx/mime.types /tmp/ngxc/ 2>/dev/null || true
  sed -i 's|/etc/nginx|/tmp/ngxc|g' /tmp/ngxc/nginx.conf /tmp/ngxc/sites-enabled/*.conf /tmp/ngxc/snippets/*.conf
  nginx -t -c /tmp/ngxc/nginx.conf"
fi

say "5/6 Installation et rechargement à chaud"
if [ "$DRY_RUN" = "1" ]; then
  echo "  [dry-run] mv des fichiers candidats + systemctl reload nginx"
else
ssh "$HOST" "set -e
  mv /etc/nginx/nginx.conf.candidate /etc/nginx/nginx.conf
  mv /etc/nginx/snippets/proofcore-ops.conf.candidate /etc/nginx/snippets/proofcore-ops.conf
  nginx -t
  systemctl reload nginx
  echo '  nginx rechargé (aucune coupure)'"
fi

say "6/6 Limite mémoire du conteneur"
if [ "$DRY_RUN" = "1" ]; then
  echo "  [dry-run] compose up -d app avec mem_limit=4g"
else
ssh "$HOST" "set -e
  cp /tmp/pc-compose.yml $APP_DIR/docker-compose.yml
  cd $APP_DIR
  docker compose --env-file $SECRETS up -d app
  sleep 8
  printf '  memory_limit = %s\n' \"\$(docker inspect proofcore-app --format '{{.HostConfig.Memory}}')\"
  printf '  health       = %s\n' \"\$(docker inspect proofcore-app --format '{{.State.Health.Status}}')\""
fi

say "Vérification"
sleep 3
curl -sSI --max-time 15 https://proofcore.online/ | grep -iE 'HTTP/|cache-control|x-cache-status' || true
printf '\nattendu : cache-control contient s-maxage=60 ; HTTP/2 200\n'
printf 'Retour arrière si besoin :\n'
printf '  sudo cp /root/nginx.conf.bak.%s /etc/nginx/nginx.conf\n' "$STAMP"
printf '  sudo cp /root/proofcore-ops.conf.bak.%s /etc/nginx/snippets/proofcore-ops.conf\n' "$STAMP"
printf '  sudo nginx -t && sudo systemctl reload nginx\n'

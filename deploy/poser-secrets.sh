#!/usr/bin/env bash
# Pose des secrets sur le serveur, depuis votre ordinateur, sans jamais les afficher.
#
#   ./deploy/poser-secrets.sh connexion chemin/du/client_secret_….json   Google et GitHub
#   ./deploy/poser-secrets.sh google chemin/du/client_secret_….json      Google seul, rien à taper
#   ./deploy/poser-secrets.sh github CLIENT_ID      GitHub seul : le secret est lu dans le
#                                                   presse-papiers, rien à taper
#   ./deploy/poser-secrets.sh saspay-reel           argent RÉEL : attend que vous copiiez la clé,
#                                                   puis met le secret du webhook à coller
#                                                   chez SasPay dans le presse-papiers
#   ./deploy/poser-secrets.sh saspay-webhook        change seulement le secret du webhook, et le
#                                                   met dans le presse-papiers ; la clé reste
#   ./deploy/poser-secrets.sh saspay-cle            remplace seulement la clé réelle, et refuse
#                                                   celle qui est déjà posée
#   ./deploy/poser-secrets.sh saspay                                     paiements
#
# Les valeurs passent par l'entrée de ssh : ni l'historique, ni la liste des processus, ni le
# dépôt ne les voient. L'ancien fichier est gardé à côté, et remis si le site ne redémarre pas.
set -euo pipefail

SERVER="${PROOFCORE_SERVER:-root@104.237.11.45}"
KEY="${PROOFCORE_SSH_KEY:-$HOME/.ssh/proofcore_vps}"
fail() { printf '✗ %s\n' "$*" >&2; exit 1; }

# Lit une valeur sans l'afficher. $1 : la question. $2 : la forme attendue.
ask() {
  local value
  read -rsp "$1 (rien ne s'affiche) : " value || true
  printf '\n' >&2
  value="${value//[$'\r\n\t ']/}"
  [[ "$value" =~ $2 ]] || fail "Valeur vide ou de forme inattendue. Rien n'a été changé."
  printf '%s' "$value"
}

# Le presse-papiers, sans espaces ni retours à la ligne.
clip() {
  local value
  if [ "${XDG_SESSION_TYPE:-}" = wayland ]; then value="$(wl-paste -n 2>/dev/null || true)"
  else value="$(xclip -selection clipboard -o 2>/dev/null || true)"; fi
  printf '%s' "${value//[$'\r\n\t ']/}"
}

case "${1:-}" in
  connexion | google)
    file="${2:-}"
    [ -f "$file" ] || fail "Donnez le chemin du fichier JSON téléchargé chez Google."
    google="$(node -e '
      const { web } = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
      const back = "https://proofcore.online/api/auth/oauth/google/callback";
      if (!web?.client_id || !web.client_secret) throw new Error("not a web client");
      if (!web.redirect_uris?.includes(back)) throw new Error("missing redirect " + back);
      const safe = /^[A-Za-z0-9._-]+$/;
      if (!safe.test(web.client_id) || !safe.test(web.client_secret)) throw new Error("shape");
      console.log(`GOOGLE_CLIENT_ID=\x27${web.client_id}\x27\nGOOGLE_CLIENT_SECRET=\x27${web.client_secret}\x27`);
    ' "$file" 2>/dev/null)" || fail "Ce fichier n'est pas un client Web Google pour proofcore.online."
    path=/api/auth/providers
    lines="$google"
    expected='"google":true'
    if [ "$1" = connexion ]; then
      read -rp "Client ID GitHub : " github_id
      [[ "$github_id" =~ ^[A-Za-z0-9._-]{16,}$ ]] || fail "Client ID GitHub de forme inattendue."
      github_secret="$(ask "Client secret GitHub" '^[A-Za-z0-9_]{30,}$')"
      lines="$google
GITHUB_CLIENT_ID='$github_id'
GITHUB_CLIENT_SECRET='$github_secret'"
      expected='"google":true,"github":true'
    fi
    ;;
  github)
    github_id="${2:-}"
    [[ "$github_id" =~ ^[A-Za-z0-9._-]{16,}$ ]] || fail "Donnez le Client ID GitHub après « github »."
    secret="$(clip)"
    [[ "$secret" =~ ^[a-f0-9]{40}$ ]] ||
      fail "Le presse-papiers ne contient pas un secret GitHub. Copiez-le chez GitHub, puis relancez. Rien n'a été changé."
    # GitHub dit lui-même si la paire est bonne : un faux code n'est examiné qu'après elle.
    printf 'data = "client_id=%s&client_secret=%s&code=none"\n' "$github_id" "$secret" |
      curl -s -m 15 -K - -H 'Accept: application/json' https://github.com/login/oauth/access_token |
      grep -q bad_verification_code || fail "GitHub refuse ce secret. Rien n'a été changé."
    lines="GITHUB_CLIENT_ID='$github_id'
GITHUB_CLIENT_SECRET='$secret'"
    path=/api/auth/providers
    expected='"github":true'
    ;;
  saspay-reel | saspay-cle)
    printf "Cette clé encaissera de l'argent RÉEL.\n"
    old=""
    if [ "$1" = saspay-cle ]; then
      # L'empreinte de la clé en place, jamais la clé : l'ancienne peut être encore copiée.
      old="$(ssh -i "$KEY" -o ConnectTimeout=15 "$SERVER" 'docker exec proofcore-app node -e "process.stdout.write(require(\"crypto\").createHash(\"sha256\").update(process.env.SASPAY_API_KEY||\"\").digest(\"hex\"))"')" ||
        fail "Serveur injoignable. Rien n'a été changé."
    fi
    printf "Copiez la %sclé SasPay (sk_live_…). J'attends…\n" "$([ -n "$old" ] && printf 'NOUVELLE ')"
    for _ in $(seq 1 "${PROOFCORE_CLIP_TRIES:-600}"); do
      key="$(clip)"
      [[ "$key" =~ ^sk_live_[A-Za-z0-9_-]{8,}$ ]] && [ "$(printf '%s' "$key" | sha256sum | cut -d' ' -f1)" != "$old" ] && break
      key=""; sleep 1
    done
    [ -n "$key" ] || fail "Aucune nouvelle clé réelle copiée. Rien n'a été changé."
    # Une lecture seule : SasPay dit si la clé est valable, aucun paiement n'est créé.
    printf 'header = "Authorization: Bearer %s"\n' "$key" |
      curl -s -m 15 -o /dev/null -w '%{http_code}' -K - https://api.saspay.me/api/v1/networks/ |
      grep -q '^200$' || fail "SasPay refuse cette clé. Rien n'a été changé."
    printf '✓ Clé acceptée par SasPay.\n'
    # SasPay éprouve l'adresse avec un message signé au moment de l'ajout : le serveur doit
    # donc connaître le secret avant. On le crée ici, et c'est SasPay qui le reçoit ensuite.
    hook="$(openssl rand -hex 32)"
    lines="SASPAY_API_KEY='$key'
SASPAY_BASE_URL="
    [ "$1" = saspay-cle ] || lines="$lines
SASPAY_WEBHOOK_SECRET='$hook'"
    path=/health
    expected='"provider":"saspay","configured":true'
    ;;
  saspay-webhook)
    hook="$(openssl rand -hex 32)"
    lines="SASPAY_WEBHOOK_SECRET='$hook'"
    path=/health
    expected='"provider":"saspay","configured":true'
    ;;
  saspay)
    key="$(ask "Clé SasPay (sk_test_… ou sk_live_…)" '^sk_(test|live)_[A-Za-z0-9_-]{8,}$')"
    if [[ "$key" == sk_live_* ]]; then
      read -rp "Cette clé encaisse de l'argent RÉEL. Tapez REEL pour continuer : " sure
      [ "$sure" = REEL ] || fail "Arrêté. Rien n'a été changé."
    fi
    hook="$(ask "Secret du webhook SasPay" "^[^']{8,}$")"
    # Vide : l'adresse suit la clé. Une adresse réelle avec une clé d'essai débiterait.
    lines="SASPAY_API_KEY='$key'
SASPAY_WEBHOOK_SECRET='$hook'
SASPAY_BASE_URL="
    path=/health
    expected='"provider":"saspay","configured":true'
    ;;
  *) fail "Usage : $0 connexion fichier.json | $0 google fichier.json | $0 github CLIENT_ID | $0 saspay-reel | $0 saspay-webhook | $0 saspay-cle | $0 saspay" ;;
esac

remote='
set -euo pipefail
file=/opt/proofcore/secrets.env
cd /opt/proofcore/app
umask 077
new="$(cat)"
# Une mise en ligne en cours redémarre les mêmes conteneurs : attendre qu elle finisse.
exec 9> /run/lock/proofcore-deploy; flock -w 600 9 || { echo "✗ Une mise en ligne est en cours : relancez dans quelques minutes. Rien n a été changé." >&2; exit 1; }
names="$(printf "%s\n" "$new" | cut -d= -f1)"
for name in $names; do
  [ "$name" = SASPAY_BASE_URL ] || grep -q "$name:" docker-compose.yml || {
    echo "✗ Le serveur ne connaît pas encore $name : déployez d abord la nouvelle version." >&2; exit 1; }
done
cp -p "$file" "$file.avant"
next="$(mktemp "$file.XXXXXX")"
grep -vE "^($(printf "%s" "$names" | paste -sd"|"))=" "$file" > "$next" || true
printf "%s\n" "$new" >> "$next"
chmod 600 "$next"; mv "$next" "$file"
start() { docker compose --env-file "$file" up -d --no-build app >/dev/null 2>&1; }
answers() {
  for _ in $(seq 1 30); do
    curl -fsS "http://127.0.0.1:3000$1" 2>/dev/null | grep -qF "$2" && return 0
    sleep 2
  done
  return 1
}
if start && answers "$1" "$2"; then
  echo "✓ Posé, et le site le confirme."
else
  mv "$file.avant" "$file"; start || true
  echo "✗ Le site n a pas confirmé : les anciens réglages sont remis." >&2; exit 1
fi
'
[ -f "$KEY" ] || fail "Clé ssh introuvable : $KEY"
printf 'Envoi au serveur, puis redémarrage du site (quelques secondes)…\n'
printf '%s\n' "$lines" |
  ssh -i "$KEY" -o ConnectTimeout=15 "$SERVER" "bash -c $(printf '%q' "$remote") poser $(printf '%q %q' "$path" "$expected")"
if [ "$1" = saspay-reel ] || [ "$1" = saspay-webhook ]; then
  if [ "${XDG_SESSION_TYPE:-}" = wayland ]; then printf '%s' "$hook" | wl-copy
  else printf '%s' "$hook" | xclip -selection clipboard >/dev/null 2>&1; fi
  printf '→ Le secret du webhook est copié. Collez-le chez SasPay dans « Secret de signature », puis « Ajouter l’endpoint ».\n'
fi

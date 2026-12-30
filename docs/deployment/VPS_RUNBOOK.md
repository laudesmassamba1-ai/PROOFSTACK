# PROOFCORE — VPS 104.237.11.45 : état vérifié et runbook

> Relevé du 2026-12-11, en lecture seule, sur `ubuntu-6gb-la-11ji` (Ubuntu 26.04.1 LTS,
> 4 vCPU, 6 Go RAM, 30 Go de disque). Chaque ligne ci-dessous vient d'une commande
> exécutée ; rien n'est supposé.

## 1. Ce qui est DÉJÀ en place (ne pas refaire)

| Élément        | État vérifié                                                                                                                                                    |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Système        | Ubuntu 26.04.1 LTS, noyau 7.0.0-44-generic                                                                                                                      |
| Docker         | 29.1.3, actif                                                                                                                                                   |
| Docker Compose | plugin v2.40.3 (`docker compose`)                                                                                                                               |
| Nginx          | 1.28.3, config valide (`nginx -t` OK)                                                                                                                           |
| Redis          | actif, `maxmemory 768mb`, `maxmemory-policy allkeys-lru`, AUTH requise                                                                                          |
| UFW            | actif, 22/80/443 seulement (v4 + v6)                                                                                                                            |
| Fail2ban       | 1.1.0, actif                                                                                                                                                    |
| Certbot        | installé, cert `proofcore.online` présent                                                                                                                       |
| TLS            | TLS 1.2/1.3, HTTP/2 **et HTTP/3**, HSTS 6 mois, Cloudflare origin pull                                                                                          |
| Brotli         | **actif et confirmé en production** (`content-encoding: br`)                                                                                                    |
| Gzip           | actif en repli, `gzip_static on`                                                                                                                                |
| Rate limiting  | 4 zones : `api` 30 r/s, `auth` 3 r/s, `pages` 120 r/s, `global` 5000 r/s                                                                                        |
| Micro-caching  | actif, 10 s sur 200/404, stale-while-revalidate, cache lock                                                                                                     |
| App            | `proofcore-app` healthy, `/health` → `{"status":"ok","database":"ok"}`                                                                                          |
| n8n            | `proofcore-n8n` healthy, éditeur sur `127.0.0.1:5678` uniquement                                                                                                |
| Site public    | `https://proofcore.online` → HTTP 200 en 161 ms                                                                                                                 |
| Version        | image `proofcore/app:latest` construite depuis `733c234` ; `master` à `56da539` (voir 3.9)                                                                      |
| Modules        | les 4 forfaits publics (Starter, Developer, Team, Agency) vendent les 6 modules exécutés (`world, flow, exit, fail, clean, offense`) ; Enterprise est sur devis |
| Sauvegarde     | `/opt/proofcore/backup-db.sh`, cron 03:15 UTC, rétention 7 jours                                                                                                |
| Promtail       | installé mais **arrêté** : `GRAFANA_LOKI_API_KEY` vaut `<LOKI_API_KEY>`                                                                                         |
| Swap           | aucun, et **impossible** sur cet hôte (LXC) — voir 2.2                                                                                                          |

**Conclusion : la demande « installe Docker, Nginx, Redis, UFW, Fail2ban, configure le
reverse proxy avec Gzip/Brotli, rate limiting et micro-caching » est déjà satisfaite.**
Réinstaller casserait une configuration plus fine que ce qui serait réécrit.

## 2. Ce qui MANQUE réellement (par ordre de gravité)

### 2.1 Disque à 93 % — le seul problème bloquant

```
/dev/dm-33   30G   28G   2.3G   93%  /
```

Le coupable est identifié : `/var/lib/docker` = 26 Go, dont **21 Go de cache de build**
(`docker system df` → Build Cache 20.95 GB, 17.71 GB récupérables).

Sans ce nettoyage, le prochain déploiement échoue en `no space left on device`, et
Postgres/SQLite peuvent corrompre en écriture partielle. **À faire avant tout le reste.**

### 2.2 Aucun swap — et aucun swap possible

```
Swap: 0 0 0
fallocate -l 4G /swapfile && swapon /swapfile
swapon: /swapfile: swapon failed: Operation not permitted
```

Le VPS est un conteneur LXC : `swapon` y est refusé faute de `CAP_SYS_ADMIN`. Vérifié le
2026-12-12 ; le fichier de 4 Go créé pour l'essai a été supprimé. **Il n'y a donc pas de
swap à ajouter, et la recommandation précédente était fausse.**

La mitigation réelle est déjà en place : `mem_limit: 2g` et `memswap_limit: 2g` sur le
service `app`, `mem_limit: 128m` sur promtail. Le risque OOM reste sur les builds, qui
tournent hors conteneur : construire quand l'app est calme, et jamais deux builds en
parallèle.

### 2.3 SSH : mot de passe root accepté

```
PermitRootLogin yes
PasswordAuthentication yes
```

C'est la faille la plus exploitable du serveur. Fail2ban amortit, il ne corrige pas.
La clé `proofcore_vps` est déjà installée et testée : le mot de passe peut être coupé.

### 2.4 n8n : workflows importés, mais trois doublons

- Vérifié le 2026-12-12 : `proofcore-payments` et `proofcore-site-monitor` sont tous deux
  importés, et `N8N_WEBHOOK_URL` est défini côté app. Les conteneurs `proofcore-app` et
  `proofcore-n8n` partagent le réseau `proofcore_default` : `proofcore-n8n` résout en
  `172.20.0.2`. Le câblage app → n8n est donc fait.
- Reste un **ménage** : trois workflows portent le nom « PROOFCORE — Welcome Email »
  (`OojBersJRLqHj7lN`, `5yhej3alKvdCqh9U`, `DD7Ru2xsgWDMdY1B`). Il faut garder celui qui
  est actif et supprimer les autres, sinon un même événement peut envoyer trois mails.
- `N8N_RUNNERS_ENABLED` et `DB_SQLITE_POOL_SIZE` manquent (dépréciations signalées par
  n8n lui-même).

### 2.5 Pas de dépôt git sur le serveur

`/opt/proofcore/app` n'est pas un dépôt git : le déploiement est un copier-coller. Aucun
`git pull`, aucun retour arrière possible, aucune trace de ce qui tourne.

## 3. Runbook — commandes exactes

À exécuter en root sur le VPS. Chaque bloc est idempotent : le relancer ne casse rien.

### 3.1 Libérer le disque (fait gagner ~17 Go)

```bash
docker builder prune -af
docker image prune -f
df -h /
```

### 3.2 Swap — impossible (voir 2.2)

`swapon` renvoie `Operation not permitted` : l'hôte est un conteneur LXC. Il n'y a rien à
faire ici, et relancer les anciennes commandes ne ferait que recréer un fichier de 4 Go
inutilisable. Le `mem_limit` du compose est la seule protection mémoire disponible.

### 3.3 Durcir SSH (la clé est déjà en place et testée)

```bash
# Vérifier D'ABORD que la clé fonctionne, sinon on se verrouille dehors :
#   ssh -i ~/.ssh/proofcore_vps root@104.237.11.45 'echo ok'
sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
sed -i 's/^#\?PermitRootLogin.*/PermitRootLogin prohibit-password/' /etc/ssh/sshd_config
sshd -t && systemctl reload ssh
```

### 3.4 Mettre à jour le système

```bash
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get upgrade -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold
apt-get autoremove -y
```

### 3.5 Importer le workflow site-monitor dans n8n

```bash
cp automation/n8n/workflows/proofcore-site-monitor.workflow.json \
   /opt/proofcore/n8n/workflows/
docker exec proofcore-n8n n8n import:workflow \
  --input=/workflows/proofcore-site-monitor.workflow.json
docker exec proofcore-n8n n8n list:workflow
```

### 3.6 Câbler l'app vers n8n

Dans `/opt/proofcore/secrets.env`, la valeur de `PROOFCORE_WEBHOOK_SECRET` existe déjà.
Il faut la même côté app :

```bash
# /opt/proofcore/app/docker-compose.yml — sous environment:
#   N8N_WEBHOOK_URL: http://proofcore-n8n:5678/webhook/proofcore-payments
#   N8N_WEBHOOK_SECRET: ${PROOFCORE_WEBHOOK_SECRET}
```

Les deux conteneurs doivent partager un réseau Docker pour que le nom `proofcore-n8n`
résolve. Sinon, utiliser l'IP de la passerelle Docker (`172.17.0.1`) et publier le port
du webhook sur la boucle locale seulement.

Puis :

```bash
cd /opt/proofcore/app && docker compose up -d
curl -s http://127.0.0.1:3000/health
```

### 3.7 Dépréciations n8n

```yaml
# /opt/proofcore/n8n/docker-compose.yml — sous environment:
N8N_RUNNERS_ENABLED: "true"
DB_SQLITE_POOL_SIZE: "2"
N8N_BLOCK_ENV_ACCESS_IN_NODE: "false"
```

### 3.8 Versionner le déploiement — fait

`/opt/proofcore/app` est un clone git de `laudesmassamba1-ai/PROOFSTACK` (branche
`master`), sans fichier modifié. Aucun `git init` à refaire.

### 3.9 Déployer une version

Le chemin normal est GitHub Actions (`.github/workflows/ci.yml`) : lint, typecheck,
tests, build de l'image, puis envoi par SSH. Le job `deploy-vps` ne s'exécute que si la
variable de dépôt `DEPLOY_ENABLED` vaut `true` et que les secrets `VPS_HOST` et
`VPS_SSH_KEY` existent. Tant que ce n'est pas le cas, le build GHCR tourne quand même
et le déploiement est simplement sauté — la CI reste verte.

```bash
gh variable set DEPLOY_ENABLED --body true      # active le déploiement (une fois)
gh run watch                                    # suit le lint, les tests et l'envoi
```

Le VPS n'a aucun identifiant de registre : le job streame l'image déjà construite,
`docker save | gzip | ssh 'docker load'`, sans rebuild sur le serveur. Avant de charger,
il tague l'image sortante `proofcore/app:pre-<sha>` pour le retour arrière.

Déploiement manuel d'urgence (sans CI), depuis un poste qui a la clé :

```bash
docker build -t proofcore/app:latest .
docker save proofcore/app:latest | gzip -1 | ssh -i ~/.ssh/proofcore_vps root@104.237.11.45 'docker load'
ssh -i ~/.ssh/proofcore_vps root@104.237.11.45 '
  cd /opt/proofcore/app
  OLD=$(git rev-parse --short HEAD)
  docker tag proofcore/app:latest "proofcore/app:pre-$OLD" || true
  git pull --ff-only origin master
  docker compose --env-file /opt/proofcore/secrets.env up -d --no-build
  curl -s http://127.0.0.1:3000/health'
```

#### 3.9.1 L'API publique tourne dans ce conteneur

Depuis le commit `14213f6`, nginx envoie `/api/`, `/v1/` et `/health` au conteneur
`proofcore-app` (`127.0.0.1:3000`). Vérifié le 27 décembre 2026 : `https://proofcore.online/health`
répond depuis nginx, et sa réponse diffère de celle de l'ancien Worker. Déployer l'image déploie
donc aussi l'API, et ses secrets (SasPay compris) vivent dans `/opt/proofcore/secrets.env`.

L'ancien Worker `proofcore-api.laudesmassamba1.workers.dev` répond encore, avec sa propre base :
n'y posez aucune clé de paiement.

#### 3.9.1.1 Paddle (carte et PayPal)

Avant de déployer une image avec Paddle en production :

- dans `/opt/proofcore/secrets.env` : `PADDLE_API_KEY` (clé live), `PADDLE_WEBHOOK_SECRET`
  (secret de la destination `https://proofcore.online/api/webhooks/paddle`) et
  `PADDLE_ENVIRONMENT=production` ;
- dans les variables GitHub du dépôt : `VITE_PADDLE_ENVIRONMENT=production` et
  `VITE_PADDLE_CLIENT_TOKEN` (jeton public `live_…`). Sans elles, le build CI compile une
  page tarifaire sans configuration Paddle et le paiement refuse de s'initialiser ;
- sur le VPS, la snippet nginx `deploy/nginx/snippets/proofcore-ops.conf` doit être à jour
  (CSP Paddle.js/Retain) puis rechargée : `nginx -t && systemctl reload nginx`.

Build manuel d'urgence : passer `--build-arg VITE_PADDLE_ENVIRONMENT=production
--build-arg VITE_PADDLE_CLIENT_TOKEN=live_…`.

Retour arrière : `docker tag proofcore/app:pre-<sha> proofcore/app:latest`, puis
`docker compose --env-file /opt/proofcore/secrets.env up -d --no-build`. Les migrations
SQL se rejouent au démarrage ; sauvegarder la base avant tout déploiement qui en ajoute
une (voir 3.10).

#### 3.9.2 Débit de la file de scans et durabilité SQLite

Le conteneur `scan` tient deux files séparées :

| Scans                              | Lus en même temps                              | Réglage                                     |
| ---------------------------------- | ---------------------------------------------- | ------------------------------------------- |
| Sans navigateur (aperçus gratuits) | 24                                             | `SCAN_ENGINE_ACTIVE`                        |
| Avec navigateur                    | 5 toujours, jusqu'à 12 si la machine le permet | `SCAN_BROWSER_SESSIONS`, `SCAN_BROWSER_MAX` |

Le nombre de navigateurs suit la machine (`apps/api/src/browser-capacity.ts`) : il monte d'un
toutes les quatre secondes tant que la mémoire reste sous 70 % et le processeur sous 80 %, et
il descend, sans couper un scan, quand la mémoire passe 88 %. Les scans qu'une personne regarde
passent avant les lots, qui gardent une place sur quatre. Pour voir l'état :
`docker exec proofcore-scan node -e "fetch('http://127.0.0.1:3001/engine/health').then(r=>r.json()).then(console.log)"`.

Mesuré le 27 décembre 2026 sur un poste de développement chargé, avec une page de 400 lignes :
490 Mo pour Chromium, puis 140 Mo et 60 fils par session. La tenue de 12 sessions sur le VPS
est **NON VÉRIFIÉE**.

Pour mesurer la file des lots :

```bash
cd /opt/proofcore/app/apps/api
NODE_ENV=test ALLOW_PRIVATE_SCANS=true SCAN_BENCH_JOBS=240 SCAN_BENCH_CONCURRENCY=8 \
  node --experimental-sqlite --import tsx scripts/scan-queue-throughput.ts
```

Mesures du 2026-12-14 (4 vCPU, disque 98 % plein, rapports compressés) :

- `synchronous=NORMAL` : ~17–20 scans/s, soit ~1,5–1,7 M/jour ;
- `SQLITE_SYNCHRONOUS=OFF` : ~47–59 scans/s, soit ~4–5 M/jour ;
- stockage durable : ~87 Ko/scan (contre ~146 Ko avant compression des rapports).

`SQLITE_SYNCHRONOUS=OFF` supprime les fsync de commit et de checkpoint : une coupure de
courant peut corrompre la base. Ne l'activer qu'avec des sauvegardes `VACUUM INTO`
testées (3.10) et une restauration déjà répétée.

Mur physique : 2 M scans/jour × 87 Ko ≈ **174 Go/jour**. Le VPS a ~6,5 Go libres. Aucune
compression ne rend 2 M scans/jour durables sur ce disque : il faut une rétention courte
ou un stockage objet externe, et le décider avant d'annoncer la capacité.

### 3.10 Sauvegarde quotidienne de la base

`/opt/proofcore/backup-db.sh` prend un instantané cohérent avec `VACUUM INTO` (un `cp`
d'une base ouverte peut capturer un fichier à moitié écrit), puis supprime les copies de
plus de sept jours. Planifié par `/etc/cron.d/proofcore-backup` à 03:15 UTC :

```bash
ls -la /opt/proofcore/backups
/opt/proofcore/backup-db.sh && echo ok      # exécution manuelle, testée le 2026-12-12
```

## 4. Sur la cible « 1 million d'utilisateurs actifs »

Il faut le dire net : **4 vCPU / 6 Go ne portent pas 1 M d'utilisateurs actifs.** Ce
serveur tient honorablement quelques milliers de visiteurs par jour avec le micro-cache
en place. Un million d'actifs demande une autre architecture :

- le statique et le cache à l'edge (Cloudflare, déjà en place) absorbent la lecture ;
- l'API doit être répliquée horizontalement derrière un load balancer ;
- la base doit sortir de SQLite vers Postgres managé avec réplicas de lecture ;
- les sessions et compteurs doivent vivre dans Redis (déjà là) ;
- les jobs (n8n, scans) doivent tourner sur des workers séparés, pas sur le nœud web.

Le chemin réaliste : ce VPS reste l'origine et l'ordonnanceur, Cloudflare absorbe le
trafic, et on ajoute des nœuds applicatifs quand la charge le justifie. C'est un
objectif d'architecture, pas une case à cocher dans une installation.

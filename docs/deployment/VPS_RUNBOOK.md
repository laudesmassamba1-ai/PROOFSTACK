# PROOFCORE — VPS 104.237.11.45 : état vérifié et runbook

> Relevé du 2026-12-11, en lecture seule, sur `ubuntu-6gb-la-11ji` (Ubuntu 26.04.1 LTS,
> 4 vCPU, 6 Go RAM, 30 Go de disque). Chaque ligne ci-dessous vient d'une commande
> exécutée ; rien n'est supposé.

## 1. Ce qui est DÉJÀ en place (ne pas refaire)

| Élément | État vérifié |
| --- | --- |
| Système | Ubuntu 26.04.1 LTS, noyau 7.0.0-44-generic |
| Docker | 29.1.3, actif |
| Docker Compose | plugin v2.40.3 (`docker compose`) |
| Nginx | 1.28.3, config valide (`nginx -t` OK) |
| Redis | actif, `maxmemory 768mb`, `maxmemory-policy allkeys-lru`, AUTH requise |
| UFW | actif, 22/80/443 seulement (v4 + v6) |
| Fail2ban | 1.1.0, actif |
| Certbot | installé, cert `proofcore.online` présent |
| TLS | TLS 1.2/1.3, HTTP/2 **et HTTP/3**, HSTS 6 mois, Cloudflare origin pull |
| Brotli | **actif et confirmé en production** (`content-encoding: br`) |
| Gzip | actif en repli, `gzip_static on` |
| Rate limiting | 4 zones : `api` 30 r/s, `auth` 3 r/s, `pages` 120 r/s, `global` 5000 r/s |
| Micro-caching | actif, 10 s sur 200/404, stale-while-revalidate, cache lock |
| App | `proofcore-app` healthy, `/health` → `{"status":"ok","database":"ok"}` |
| n8n | `proofcore-n8n` healthy, éditeur sur `127.0.0.1:5678` uniquement |
| Site public | `https://proofcore.online` → HTTP 200 en 161 ms |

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

### 2.2 Aucun swap

```
Swap: 0 0 0
```

Sur 6 Go de RAM avec n8n + app + Redis + Nginx + Docker, un pic de build OOM-tue le
process le plus gourmand — en pratique l'app. Un swap de 4 Go avec `swappiness=10` est
la bonne valeur : il ne sert qu'en secours, jamais en régime normal.

### 2.3 SSH : mot de passe root accepté

```
PermitRootLogin yes
PasswordAuthentication yes
```

C'est la faille la plus exploitable du serveur. Fail2ban amortit, il ne corrige pas.
La clé `proofcore_vps` est déjà installée et testée : le mot de passe peut être coupé.

### 2.4 n8n : un seul workflow, et le câblage est incomplet

- Sur le serveur : `proofcore-payments` seulement. Le workflow `site-monitor` du dépôt
  n'y est pas importé.
- `N8N_WEBHOOK_URL` n'est pas défini dans `/opt/proofcore/app/docker-compose.yml`
  (les deux variables sont vides par défaut) : **l'app n'appelle donc jamais n8n.**
  Le workflow paiements est importé mais ne reçoit rien.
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

### 3.2 Swap 4 Go

```bash
if ! swapon --show | grep -q .; then
  fallocate -l 4G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
sysctl -w vm.swappiness=10
grep -q '^vm.swappiness' /etc/sysctl.conf || echo 'vm.swappiness=10' >> /etc/sysctl.conf
free -m | grep -i swap
```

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

### 3.8 Versionner le déploiement

```bash
cd /opt/proofcore/app
git init
git add -A
git commit -m "chore: état déployé du $(date -I)"
git remote add origin <dépôt GitHub>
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

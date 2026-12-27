# Rapport — correctifs VPS et mise à jour CLI (2026-12-15)

Demande utilisateur : « continue à régler tous les soucis du VPS » (4 vCPU, 6 Go RAM, conteneur LXC, 104.237.11.45, proofcore.online) + « installe la mise à jour de proofcore cli ».

## Constat

Le VPS tournait déjà avec : Ubuntu 26.04.1, Docker + Compose 2.40.3, Nginx 1.28.3 + Brotli, Redis (auth, 768 Mo), UFW actif (22/80/443), Fail2ban (4 jails), conteneur `proofcore-app` sain, HTTPS Let's Encrypt valide jusqu'au 2027-03-11.

Écarts trouvés et traités :

1. SWAP 4 Go absent → création refusée par le noyau (`swapon: Operation not permitted`). Cause : le VPS est un conteneur **LXC** (`systemd-detect-virt` = `lxc`) ; le swap ne peut être activé que par l'hôte. Fichier `/swapfile` supprimé, aucune ligne ajoutée à `/etc/fstab`. Garde-fou existant : `mem_limit: 4g` sur le conteneur applicatif + Redis `maxmemory 768mb`.
2. Nginx n'avait pas reçu les configurations versionnées : redirection HTTP→HTTPS absente (port 80 servait le site en clair), micro-cache 10 s au lieu de 60 s, HSTS court. Appliquées depuis le dépôt (sauvegardes `/root/*.bak.20261215-101412`).
3. `nginx.conf` de production contenait le correctif IPv6 (`resolve` + `ipv6=off` pour l'upstream Cloudflare Worker) absent du dépôt → reporté dans `deploy/nginx/nginx.conf`.
4. Limite mémoire du conteneur en production : 2 Go alors que `docker-compose.yml` versionné indique 4 Go → compose appliqué et conteneur recréé (`proofcore-app` healthy, `HostConfig.Memory=4294967296`).
5. Certbot : verrou `.certbot.lock` dû à un `--dry-run` interrompu → nettoyé, aucune instance restante.

## Preuves

- `nginx -t` : syntaxe valide.
- `https://proofcore.online/` : `HTTP/2 200`, `x-cache-status: MISS` puis `HIT`, `content-encoding: br` avec `Accept-Encoding: br`, `cache-control: no-cache, s-maxage=60, stale-while-revalidate=300`, HSTS `max-age=63072000; includeSubDomains; preload`.
- `http://proofcore.online/` : `301` → `https://proofcore.online/`, `www` → `301` racine.
- `https://proofcore.online/api/auth/session` : `200`.
- Conteneur : `status=running health=healthy mem=4294967296 restart=0`.
- `apt-get -s upgrade` : 0 paquet en attente.
- Services : `nginx=active redis-server=active docker=active fail2ban=active certbot.timer=active`.
- CLI local : `npx tsc -p packages/cli/tsconfig.json` OK ; `proofcore --version` = `0.6.3` ; `proofcore --help` liste `manual`.

## Tableau de livraison

| Fonction                                                | Code présent      | Test exécuté                                                      | Test réussi    | Parcours vérifié              | Production vérifiée       |
| ------------------------------------------------------- | ----------------- | ----------------------------------------------------------------- | -------------- | ----------------------------- | ------------------------- |
| Mise à jour système VPS                                 | Oui (VPS)         | `apt-get -s upgrade`                                              | Oui (0 paquet) | Non requis                    | VÉRIFIÉ                   |
| SWAP 4 Go                                               | Non (bloqué LXC)  | `swapon /swapfile` → refus noyau                                  | Non            | Non                           | ABSENT — blocage hôte LXC |
| UFW 22/80/443                                           | Oui (VPS)         | `ufw status`                                                      | Oui            | Non requis                    | VÉRIFIÉ                   |
| Fail2ban (4 jails)                                      | Oui (VPS)         | `fail2ban-client status`                                          | Oui            | Non requis                    | VÉRIFIÉ                   |
| Docker + Compose                                        | Oui (VPS)         | `docker compose version`, `docker ps`                             | Oui            | Non requis                    | VÉRIFIÉ                   |
| Nginx reverse proxy + Brotli + micro-cache + rate limit | Oui (dépôt + VPS) | `nginx -t`, curl HTTPS/HTTP, `x-cache-status`, `content-encoding` | Oui            | Oui (curl externe)            | VÉRIFIÉ                   |
| Limite mémoire 4 Go                                     | Oui (dépôt + VPS) | `docker inspect`                                                  | Oui            | Oui (site + API 200)          | VÉRIFIÉ                   |
| Mise à jour CLI PROOFCORE                               | Oui               | `tsc`, `proofcore --version`, `--help`                            | Oui            | Non (commande help seulement) | PARTIEL                   |

## Limites connues

- Le swap 4 Go n'est pas activable depuis le conteneur : demande à l'hébergeur de l'activer côté LXC.
- Le mot de passe root a été partagé dans la conversation : à changer, et SSH par mot de passe à désactiver (`PasswordAuthentication no`) une fois la clé vérifiée.
- L'objectif « 1 million d'utilisateurs actifs » ne se démontre pas sur 4 vCPU / 6 Go sans test de charge réel ; seuls les leviers gratuits (cache, compression, limite de débit, keepalive) sont en place.

Retour arrière éventuel :
`cp /root/nginx.conf.bak.20261215-101412 /etc/nginx/nginx.conf` (idem snippets/vhosts), puis `nginx -t && systemctl reload nginx`.

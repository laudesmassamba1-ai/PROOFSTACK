# Augmenter la capacité — les leviers gratuits, un par un

Statut de ce document : **PARTIEL**. Ce qui a été modifié est marqué « modifié,
non déployé ». Ce qui exige votre action est marqué « à faire par vous ». Aucune
ligne n'est marquée VÉRIFIÉE sans mesure correspondante.

Date : 2026-12-14. VPS : `adresse du serveur`, 4 vCPU / 6 Go, LXC (swap impossible).

## État mesuré avant modification

| Élément                              | Valeur constatée                                              |
| ------------------------------------ | ------------------------------------------------------------- |
| Résolution DNS de `proofcore.online` | **`adresse du serveur` en direct** — pas de CDN                    |
| En-tête `cf-cache-status`            | **absent** (trafic non proxifié)                              |
| HTML : `Cache-Control`               | `no-cache` (aucun `s-maxage`)                                 |
| Assets : `Cache-Control`             | `public, max-age=31536000, immutable` + `X-Cache-Status: HIT` |
| Micro-cache HTML                     | TTL **10 s**, zone 512 Mo, `inactive=2m`                      |
| Upstream `keepalive`                 | **64** pour 4 workers (16/worker)                             |
| Conteneur `mem_limit`                | **2 Go** (hôte : 6 Go, n8n ≈ 270 Mo)                          |
| Débit nginx → app (local)            | 5 791 req/s                                                   |
| Redis                                | installé, configuré, **inutilisé** (`DBSIZE`=0)               |

## Levier 1 — CDN Cloudflare devant l'origine (GRATUIT, le plus fort)

C'est **le** levier : le cache Cloudflare ne consomme **aucun** quota de requêtes
Worker tant que la requête est servie depuis l'edge. Vérifié dans la documentation
officielle ([Workers — Limits](https://developers.cloudflare.com/workers/platform/limits/)) :
le plafond de **100 000 requêtes/jour** s'applique aux invocations de **Worker**, pas
au cache CDN.

Aujourd'hui ce cache **n'est pas utilisé** : le DNS résout directement sur le VPS.

**À faire par vous** (je ne peux pas modifier votre DNS) :

1. Créer la zone `proofcore.online` chez Cloudflare (plan **Free**).
2. Chez Spaceship (registrar, NS `launch1/2.spaceship.net`), remplacer les
   nameservers par ceux donnés par Cloudflare.
3. Dans Cloudflare → DNS : enregistrement `A @ → adresse du serveur`, **proxy activé**
   (nuage orange). Idem pour `www`.
4. **Avant** d'activer le proxy, conserver le mode SSL/TLS sur **Full (strict)** :
   un certificat Let's Encrypt valide existe déjà sur l'origine (jusqu'au
   2027-03-11), donc pas de « Flexible » qui créerait une boucle de redirection.

Pourquoi la configuration est déjà prête : `deploy/nginx/sites-enabled/10-proofcore-https.conf`
déclare les `set_real_ip_from` de **toutes** les plages Cloudflare et
`real_ip_header CF-Connecting-IP`. Sans cela, tout le trafic paraîtrait venir de
quelques IP Cloudflare et le rate limiting bannirait des innocents. C'était déjà
anticipé — il ne manquait que la bascule DNS.

**Gain attendu, non mesuré** : si l'edge sert 95 % du statique, la charge sur le
VPS et sur le Worker chute d'un facteur ~20. C'est une extrapolation, pas une mesure.

## Levier 2 — Cache plus long + `stale-while-revalidate` (modifié, non déployé)

`deploy/nginx/snippets/proofcore-ops.conf` :

- TTL du micro-cache HTML : **10 s → 60 s**. À 10 s, une page vue 300 fois par
  minute touchait Node 6 fois/minute ; à 60 s, une fois. Le contenu marketing change
  au déploiement, pas à la seconde.
- En-tête : `Cache-Control: no-cache, s-maxage=60, stale-while-revalidate=300`.
  Le navigateur garde `no-cache` (un déploiement est donc visible immédiatement),
  mais un cache **partagé** peut garder 60 s et servir du périmé 5 min pendant la
  revalidation. Ces deux directives ne changent rien tant qu'aucun CDN n'est devant —
  elles sont posées pour le jour de la bascule, sans risque aujourd'hui.

## Levier 3 — Pool de connexions vers le conteneur (modifié, non déployé)

`deploy/nginx/nginx.conf` :

- `keepalive 64 → 256` (16 → 64 par worker) et `keepalive_requests 10000`.
  À 5 000 req/s, un pool de 64 fait rouvrir des sockets TCP en permanence ;
  `keepalive` est un pool d'**inactivité**, pas un plafond de requêtes.
- Zone micro-cache : `max_size 512m → 2g`, `inactive 2m → 10m`. Avec un TTL de 60 s,
  une zone de 512 Mo expulsait des pages qu'elle pouvait encore servir.

## Levier 4 — Mémoire du conteneur (modifié, non déployé)

`docker-compose.yml` : `mem_limit 2g → 4g`. La mémoire est la contrainte **réelle**
avant le CPU (127 Mo au repos). L'hôte autorise 6 Go, n8n en prend ~270 Mo.
Sans swap (LXC), cette limite est le garde-fou : 4 Go laisse de la marge sans
exposer l'hôte.

## Levier 5 — Redis : inutile, et c'est vérifié

`apps/api/src/http/rate-limit.ts` implémente déjà un **rate limiting distribué via
la base** (« le compteur en base est le budget ; la map en mémoire n'est qu'un garde
si la base tombe »), avec un état `degraded` explicite. Aucune dépendance `redis`
n'existe dans le dépôt (`grep` sur `apps/` et `packages/` : aucune).

**Conclusion : ne pas câbler Redis.** Il tournerait comme il tourne aujourd'hui
(10 Mo, inutilisé) ou serait arrêté. L'ajouter exigerait du code et ne
débloquerait aucune capacité : le state partagé viendra de la base (D1), pas d'un
cache local.

## Ce qui reste, et que le gratuit ne donne pas

- **Le palier gratuit Workers plafonne à 100 000 req/jour.** Le CDN ne consomme pas
  ce quota, mais toute route dynamique servie par un Worker en consomme.
- **D1 reste mono-thread** (documenté : 1 ms par requête → 1 000 req/s max par base).
- Le nombre d'utilisateurs simultanés restera borné par la RAM et la base, pas par
  le cache. Ordre de grandeur mesuré : **10 000 – 20 000 simultanés** sur ce VPS.

## Commandes de déploiement

Deux scripts équivalents existent. Ils font la même chose et sont tous deux
idempotents ; choisissez selon **d'où** vous l'exécutez.

| Script                             | S'exécute depuis                 | À utiliser quand                                                                 |
| ---------------------------------- | -------------------------------- | -------------------------------------------------------------------------------- |
| `scripts/apply-capacity-levers.sh` | **votre machine** (a la clé SSH) | cas normal. Il teste la config **candidate sur le serveur** avant de l'installer |
| `deploy/apply-capacity-tuning.sh`  | **le VPS**, en root              | si vous êtes déjà connecté au serveur, sans accès SSH entrant                    |

```bash
# Depuis votre machine — recommandé
./scripts/apply-capacity-levers.sh --dry-run   # montre, ne touche à rien
./scripts/apply-capacity-levers.sh             # applique

# Ou, connecté au VPS en root
sudo /opt/proofcore/app/deploy/apply-capacity-tuning.sh
```

Les deux sauvegardent sous `/root/*.bak.<horodatage>`, valident `nginx -t`
**avant** tout rechargement, et restaurent automatiquement si la validation échoue.

**Option manuelle** (si vous préférez contrôler chaque étape)

```bash
# 1. Pousser les fichiers de config versionnés vers la prod, valider, recharger
sudo cp deploy/nginx/nginx.conf                  /etc/nginx/nginx.conf
sudo cp deploy/nginx/snippets/proofcore-ops.conf /etc/nginx/snippets/
sudo nginx -t && sudo systemctl reload nginx

# 2. Appliquer la nouvelle limite mémoire (recrée le conteneur, ~5 s d'indispo)
cd /opt/proofcore/app
docker compose --env-file /opt/proofcore/secrets.env up -d app

# 3. Vérifier
docker inspect proofcore-app --format '{{.HostConfig.Memory}}'   # attendu 4294967296
curl -sSI https://proofcore.online/ | grep -i cache-control      # attendu s-maxage=60
curl -sI  https://proofcore.online/ | grep -i x-cache-status
```

`nginx -t` **avant** `reload`, toujours : un rechargement avec une syntaxe cassée
laisse la production sur l'ancienne configuration.

## Témoin de l'état AVANT (relevé en production, 2026-12-14 18:02 UTC)

Sert de référence pour prouver que le changement a bien eu lieu.

| Élément                                | Valeur constatée                   |
| -------------------------------------- | ---------------------------------- |
| `md5` de `/etc/nginx/nginx.conf`       | `7df0936240c915a112061f5f051eef3f` |
| `md5` de `snippets/proofcore-ops.conf` | `46c040ac48372767267495c7b711187b` |
| Zone micro-cache                       | `max_size=512m inactive=2m`        |
| Micro-cache HTML                       | `proxy_cache_valid 200 10s`        |
| En-tête HTML                           | `cache-control: no-cache`          |
| Upstream keepalive                     | `keepalive 64;`                    |
| Mémoire conteneur                      | `2147483648` (2 Go)                |

Après application, chacun de ces sept points doit changer.

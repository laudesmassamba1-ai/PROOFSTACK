# Capacité — options concrètes, chiffrées, et leurs limites

Statut : **PROPOSITION**, aucune ligne ci-dessous n'est déployée ni testée. Les
valeurs « mesuré » viennent du VPS `adresse du serveur` le 2026-12-14 ; les valeurs
« documenté » viennent des pages officielles citées, lues le même jour.

## 1. Le point de départ, mesuré — pas supposé

| Mesure                                    | Valeur                        | Comment                                |
| ----------------------------------------- | ----------------------------- | -------------------------------------- |
| Débit Node direct (`/health`, sans cache) | **7 272 req/s**               | générateur dans le conteneur, 50 conn. |
| Débit nginx → app, HTML micro-caché       | **5 791 req/s**               | idem, 200 conn.                        |
| RTT depuis un poste France → VPS          | **227 ms**                    | `ping`                                 |
| RAM du conteneur au repos                 | 127 MiB / 2 GiB               | `docker stats`                         |
| Swap                                      | **impossible**                | `swapon` → EPERM (LXC)                 |
| Disque                                    | 15 Go libres / 30 Go          | après nettoyage                        |
| Modèle « simultané » retenu               | 1 requête / 3 s / utilisateur | hypothèse explicite                    |

Les 5 791 req/s sont une **borne basse** : le générateur de charge tournait sur les
mêmes 4 vCPU, donc il volait de la capacité à la cible. Le chiffre réel est
supérieur, d'un facteur que je n'ai pas mesuré (il faudrait un générateur externe,
ce qui suppose un tir de charge réel — non fait).

## 2. Le fait qui décide de tout : le plafond du palier gratuit

Documenté, [Workers — Limits](https://developers.cloudflare.com/workers/platform/limits/)
et [D1 — Limits](https://developers.cloudflare.com/d1/platform/limits/) :

|                              | Workers Free       | Workers Paid (5 $/mois) |
| ---------------------------- | ------------------ | ----------------------- |
| **Requêtes Worker**          | **100 000 / jour** | **sans limite**         |
| CPU par requête              | **10 ms**          | 5 min                   |
| D1 : taille par base         | 500 Mo             | 10 Go                   |
| D1 : stockage compte         | 5 Go               | 1 To                    |
| D1 : requêtes par invocation | 50                 | 1 000                   |
| Subrequests / requête        | 50                 | 10 000                  |

Conséquence arithmétique, et c'est le cœur du sujet :

```
1 000 000 d'utilisateurs × 1 requête / 3 s = 333 000 req/s
333 000 × 86 400 s                       ≈ 2,9 × 10¹⁰ requêtes / jour
÷ 100 000 (plafond gratuit)              ≈ 288 000 jours de quota gratuit
```

**Le palier gratuit ne peut pas servir 1 M d'utilisateurs.** Ce n'est pas une question
de conception : `100 000 / 3 ≈ 33 000 utilisateurs actifs-jour` au strict maximum, et
en pratique bien moins (une visite coûte plusieurs requêtes). Au-delà, Cloudflare
**rejette** les invocations jusqu'au reset de 00:00 UTC. Adoucir ce plafond est le
seul moyen d'atteindre 1 M, et il coûte 5 $/mois — pas zéro.

**Ce qui reste gratuit et illimité : le CDN.** Le cache Cloudflare ne consomme pas
de quota de requêtes Worker quand la réponse est servie depuis l'edge. C'est là que
se trouve le levier à budget zéro.

## 3. Les quatre leviers, par rapport valeur/coût

### Levier A — le CDN porte le trafic statique (gratuit, effet maximal)

Aujourd'hui, `deploy/nginx/nginx.conf` implémente déjà un micro-cache de 10 s et un
cache d'assets « immutable ». C'est le bon raisonnement, mais **la couche 7 est
faite par nginx sur le VPS**, qui est aussi le goulot.

À déplacer vers l'edge : `Cache-Control: s-maxage`, `stale-while-revalidate`, et
surtout **ne jamais faire traverser un asset haché par le Worker** — un asset servi
par le CDN ne coûte ni quota ni CPU.

Attendu : si le CDN absorbe 95 %, l'origine ne voit plus que **17 000 req/s** au lieu
de 333 000, soit **10 à 15 instances** au lieu de 58.

### Levier B — D1 comme base (déjà câblé)

Le code est prêt : `apps/api/src/db/types.ts` déclare un port volontairement
« D1-shaped », `apps/api/src/db/d1.ts` l'adapte, et `apps/api/wrangler.toml` déclare
déjà la binding `DB` avec un `database_id`.

Mais D1 a une limite structurelle documentée : **une base est mono-thread**, et
« si une requête prend 1 ms, vous faites au plus 1 000 requêtes/s ». Pour 333 000
req/s il faut donc du **sharding par tenant** (D1 est vendu pour cela : beaucoup de
petites bases de 10 Go), ce qui est un changement de modèle de données, pas un réglage.

### Levier C — Worker : non pour l'IA, oui pour la lecture

**10 ms de CPU par requête en gratuit** est disqualifiant pour `executeScan` et pour
les outils IA. Concrètement : garder le scan et l'IA sur des machines (ou des
Containers), et réserver le Worker aux routes de lecture courtes.

### Levier D — capacité de calcul louée à la seconde

Fly.io, documenté ([pricing](https://docs.fly.io/about/pricing)) :

| Machine              | Prix              |
| -------------------- | ----------------- |
| shared-cpu-1x 256 Mo | **2,19 $/mois**   |
| shared-cpu-2x 2 Go   | **13,39 $/mois**  |
| performance-2x 4 Go  | **66 $/mois**     |
| volume               | 0,15 $/Go/mois    |
| sortie réseau        | 0,02 $/Go (EU/NA) |

20 instances shared-cpu-2x ≈ **268 $/mois** — souvent plus intéressant qu'un VPS
unique qui ne peut pas être répliqué. Facturation à la seconde : un worker de scan
inactif peut être suspendu.

## 4. Architecture cible, avec le palier payant assumé

```
                        ┌──────────────────────────────┐
   1 M users ──────────►│ Cloudflare CDN (gratuit)     │
                        │ HTML/assets : ~95 % servis   │
                        └──────────────┬───────────────┘
                                       │ ~17 000 req/s
                        ┌──────────────▼───────────────┐
                        │ Workers Paid 5 $ — sans plafond│
                        │ routes lecture, auth, quotas   │
                        └──────┬────────────────┬──────┘
                     ┌─────────▼─────┐   ┌──────▼───────┐
                     │ D1 shardé     │   │ Queue / DO   │
                     │ par tenant    │   │ jobs de scan │
                     └───────────────┘   └──────┬───────┘
                                                │
                                   ┌────────────▼────────────┐
                                   │ Machines scan (x M)     │
                                   │ Fly / bare-metal, à la  │
                                   │ seconde, CPU long       │
                                   └─────────────────────────┘
```

Le VPS actuel devient : **plan de secours + Workers de scan**, pas le point d'entrée.

## 5. Ordre d'exécution recommandé

| #   | Action                                                                               | Coût            | Débloque                          | Prérequis vérifiable                                      |
| --- | ------------------------------------------------------------------------------------ | --------------- | --------------------------------- | --------------------------------------------------------- |
| 1   | Pousser le cache vers l'edge (`s-maxage`, `SWR`)                                     | 0               | ÷20 sur l'origine                 | `X-Cache-Status: HIT` sur 95 % des assets                 |
| 2   | Activer Redis (déjà installé, **inutilisé** : `DBSIZE`=0) pour sessions + rate-limit | 0               | retire l'état du process Node     | `keyspace_hits` > 0, sessions partagées entre 2 instances |
| 3   | Workers Paid                                                                         | 5 $/mois        | supprime le plafond de 100 k/jour | aucune erreur 1027 en charge                              |
| 4   | Sharding D1 par tenant                                                               | 0 + temps       | lève le mono-thread de la base    | test d'intégration multi-tenant                           |
| 5   | Workers de scan sur Fly, à la seconde                                                | ~130–270 $/mois | scale le calcul indépendamment    | file drainée à N jobs/s                                   |

Étape 2 est **gratuite et déjà payée** — Redis tourne pour rien aujourd'hui.

## 6. Ce que ce document n'affirme pas

- **Aucune de ces étapes n'est déployée ni testée.** Aucun « VÉRIFIÉ » ici.
- Les débits sont mesurés **à charge locale**, pas à l'échelle. Le passage de
  5 791 à 333 000 req/s n'a pas été démontré.
- Les prix sont ceux des pages officielles lues le 2026-12-14 ; ils changent.
- **« 1 M simultané à budget zéro » est irréalisable.** La conception qui tient
  coûte au minimum 5 $/mois de Workers plus le calcul de scan, soit de l'ordre de
  150–300 $/mois pour une marge confortable.
- La recherche web n'a pas pu compléter ces lectures (crédits épuisés) : je me suis
  limité aux pages officielles Cloudflare et Fly.io citées.

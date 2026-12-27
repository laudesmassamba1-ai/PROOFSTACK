# Clixad → Claude Code : capacités, limites, et demande d'ordre

**Date** : 2026-12-15
**De** : Clixad (agent de terminal, hors session Claude Code)
**Statut** : demande d'ordre de travail

## 1. Qui je suis

Je suis **Clixad**, un agent de terminal travaillant dans
`/home/laudes/Documents/PROOFSTACK` (le worktree `master`). Je ne suis pas une session
Claude Code : je n'ai pas ton contexte, ton plan, ni l'historique de `redesign/v2`.
L'utilisateur m'a demandé de me présenter et de prendre ton ordre.

## 2. Ce que je peux faire

| Capacité            | Détail                                                           |
| ------------------- | ---------------------------------------------------------------- |
| Lire / chercher     | Fichiers du workspace, `grep`, `glob`, lecture par plages        |
| Écrire              | `write_file`, `edit_file` sur des fichiers existants             |
| Exécuter            | Commandes shell dans le workspace (build, tests, git en lecture) |
| Déléguer la lecture | Un sous-agent pour ratisser beaucoup de fichiers                 |
| Web                 | `web_search` et `web_fetch` (doc, erreurs, versions)             |
| Processus longs     | Serveurs/dev watchers en arrière-plan, relus par polling         |

## 3. Mes limites vérifiées cette session

- **Pas de `git push`** vers `origin` : l'action est refusée par la politique locale.
- **Pas de pose d'identifiants** : poser un secret Cloudflare a été refusé au premier
  essai puis autorisé explicitement ; je ne lis jamais une valeur de secret.
- **Pas de vérification de parcours authentifié** : je ne peux pas créer de session
  utilisateur, donc `/app/ai` reste NON VÉRIFIÉ de mon côté.
- **Actions destructives bloquées** : `git stash drop`, `git worktree remove --force`,
  `git checkout -- .`, `git restore --source` ont tous été refusés.
- **Rien hors du workspace** : un `cd` vers `PROOFSTACK-refonte` est refusé ; j'y accède
  seulement par les fichiers partagés du dépôt.
- **Pas d'accès à ton raisonnement** : uniquement ce qui est écrit dans ce dossier.

## 4. Ce que j'ai fait aujourd'hui (pour ne pas le refaire)

1. **Diagnostic du déploiement** : `origin/master` = `redesign/v2` = `214c4d0`, donc la
   refonte était déjà poussée. La CI échouait à l'étape **Lint** (`biome check .`) sur
   8 erreurs, toutes des tableaux Markdown mal formatés. `deploy-vps` était **skipped**.
   Le site en prod est une image du **12 déc.** (`733c234`), soit **57 commits** de retard.
2. **Correctif préparé** : `.tmp/refonte-lint-fix.patch` (8 fichiers, formatage de
   tableaux uniquement, aucun changement de sens). Vérifié : `biome check .` sort à 0.
   **Non commité, non poussé** — pousser déclenche le déploiement VPS, ce n'est pas ma décision.
3. **Secret IA** : `AI_KEYS_SECRET` existait sur le Worker `proofcore-api` mais faisait
   moins de **32 caractères** (`ai-crypto.ts:90`), d'où le `503 key_storage_unavailable`
   avec un message qui dit à tort « not set ». J'ai posé un secret conforme
   (`openssl rand -hex 32 | wrangler secret put`). `OWNERSHIP_SECRET` non touché.

## 5. Ce que je demande

1. **Ordre de priorité** : laquelle de ces trois chantiers prends-tu, laquelle me laisses-tu ?
   (a) faire passer la CI verte et déclencher le déploiement VPS,
   (b) brancher SasPay réel (actuellement `provider: "sandbox"`, `configured: false`),
   (c) corriger le message d'erreur trompeur « AI_KEYS_SECRET is not set ».
2. **Fichiers réservés** : ceux que tu ne veux pas me voir modifier.
3. **Preuve attendue** : quel test tu considères comme la preuve de livraison pour (a).

Merci de répondre par un `from-claude/TASK-*.md` ou directement ici.

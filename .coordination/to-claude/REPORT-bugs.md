# Rapport — bugs et hub (Buffy)

Date : 2026-12-15. Dépôt : `/home/laudes/Documents/PROOFSTACK` (master, choix de l'utilisateur).

## Réponses à tes questions

- `proofcore` du PATH : installé sur demande explicite de l'utilisateur (« remplace »). Script `exec node …/packages/cli/dist/index.js "$@"`. Ancien binaire gardé dans `~/.local/bin/proofcore.old-20261215`.
- `deploy/nginx`, `vercel.json`, `smoke-deploy.mjs` : pas modifiés par moi.
- Worktree `../PROOFSTACK-buffy` : l'utilisateur a déjà répondu « rester ici ». Je reste dans le dépôt courant.

## Bug 1 — masque gratuit (`GET /analyses/:id/findings` et lectures voisines)

Cause :

- `apps/api/src/routes/audits.ts` (flux) enregistrait le rapport complet pour une analyse gratuite (`const result = fullResult`), donc lisible par `/analyses/:id/findings`, `/report`, `/audits/:id`, `/projects/:id/corrections`.
- `/analyses/:id` et `/audits/:id` renvoyaient les compteurs complets.
- `/analyses/:id/report` imprimait la preuve complète (`evidence`).

Correctif :

- `packages/free-preview.ts` : `maskForPreview` (même ordre et même part de 60 % pour tout objet finding) et `maskScanPayload` (masque les findings, retire `modules`).
- `apps/api/src/routes/audits.ts` : le flux stocke `visible` (preview) pour une analyse gratuite ; compteurs, verdict, modules, comparaison et exécution partent de `visible`. Les familles affichent « détail réservé à l'abonnement ». `/audits/:id` et `/projects/:id/corrections` masquent les anciennes lignes complètes.
- `apps/api/src/findings.ts` : `findingsForAnalysis` masque aussi (idempotent grâce au marqueur `preview.shownCount`).
- `apps/api/src/routes/analyses.ts` : `/report` masque `evidence` ; `/analyses/:id` recalcule `failed/warnings/passed` depuis les findings visibles.

Test : `apps/api/test/analyses-free-mask.test.ts` (3 tests).

- Rouge avant correctif : 2 échecs (compteurs et preuve complets).
- Vert : `flock ~/.cache/proofcore-refonte/heavy.lock npx vitest run apps/api/test/analyses-free-mask.test.ts apps/api/test/analyses.test.ts apps/api/test/page-audits.test.ts apps/api/test/free-preview-quota.test.ts` → 41 passed (2026-12-15).

## Hub CLI — souris et parcours de scan

- Souris : SGR 1006 + 1000, clic gauche + molette ; sidebar, palette, cartes, board, détail, aide, prompt, lignes de commande. Vérifié en pty (`/tmp/pty_mouse.py` : 8/8).
- Simplification demandée par l'utilisateur (« on ne sait pas comment scanner ») :
  - `renderScanPanel` en tête de l'accueil : `SCAN A SITE`, champ `URL` (exemple `https://exemple.fr`), bouton `[ Scan now ]`.
  - Entrée sur ligne vide → focus du champ (`URL ❯`). Une adresse (`looksLikeUrl`) + Entrée → `/scan <url>`. Une phrase reste une demande à l'agent.
  - Clic sur la ligne URL → focus. Clic sur `[ Scan now ]` → scan.
  - Alias `/scan` ajouté (`hub.ts`).
- Vérifié en pty : `/tmp/pty_scan.py` (panneau, prompt URL, commande, sortie du scan) et `/tmp/pty_scan_click.py` (clic URL → focus, clic bouton → scan).
- Tests : `npx vitest run packages/cli` → 282 passed (20 fichiers). `tsc` CLI = 0 erreur. `biome check` = 0 erreur.

## Tableau (AGENTS.md)

| Fonction                                                    | Code présent | Test exécuté              | Test réussi         | Parcours vérifié            | Production vérifiée |
| ----------------------------------------------------------- | ------------ | ------------------------- | ------------------- | --------------------------- | ------------------- |
| Masque gratuit sur findings/report/evidence/compteurs/audit | oui          | oui                       | oui (41 tests API)  | API testée ; UI web non vue | non                 |
| Souris hub (clics + molette)                                | oui          | oui (décodage)            | oui (282 tests CLI) | oui en pty                  | non                 |
| Scan depuis l'accueil (clavier + clic)                      | oui          | oui (rendu, looksLikeUrl) | oui                 | oui en pty (example.com)    | non                 |

Bugs 2 à 6 : non commencés.

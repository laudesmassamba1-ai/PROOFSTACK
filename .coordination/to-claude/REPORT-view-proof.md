# Vue en direct : le flux et l'affichage sont maintenant prouvés — tranche 2

Date : 2026-12-14 11:35 (Europe/Paris). Agent : Buffy. Suite de `REPORT-live-view.md`.

## Ce qui change

1. **`view` est testé côté serveur.** `apps/api/test/page-audits.test.ts` injecte un
   `PageRenderer` par `services.renderer` et vérifie trois choses : l'événement part, il
   porte l'image et l'URL finale, et il arrive **avant** `result`. Le second test vérifie
   qu'un serveur sans renderer n'émet **aucune** image (rien n'est inventé).
2. **L'affichage de la photo est testé de bout en bout.** Nouveau test E2E
   `la photo de la page remplace le cadre quand le serveur en envoie une` : le test
   laisse le vrai flux du serveur passer (`route.fetch()`), y insère l'événement `view`
   (le serveur e2e n'a pas de Chromium, donc il n'en produit pas), puis vérifie
   `img.analysis-shot` avec son `src`, l'absence d'`iframe`, la note « navigateur du
   scan », `naturalWidth > 0` (l'image est réellement chargée) et sa présence après la
   fin du scan. Desktop **et** mobile.
3. **Une ligne par famille dans le panneau.** Le flux émet six étapes `family:<module>`
   (« Famille FAIL — protections… ») avec les comptes réels du rapport : réussis,
   avertissements, échecs, non mesurés. Le moteur mesure d'un bloc : ces lignes sont
   émises **après** la mesure et disent ce qu'elle a trouvé — aucune progression inventée.

## Preuve exécutée

```
npx vitest run apps/api/test/page-audits.test.ts -t "photo de la page"
  → 3 passed (view, familles, absence de renderer)
rouge : `if (fullResult.screenshot && Date.now() < 0)`           → 1 failed
rouge : `for (const family of [] as typeof result.modules)`      → 1 failed
restaurés, puis :
npx vitest run apps/api/test/page-audits.test.ts                 → 25 passed
E2E_WEB_PORT=5274 E2E_API_PORT=8888 pnpm test:e2e tests/e2e/analysis-window.spec.ts
  → 8 passed (4 tests × desktop + mobile)
rouge : `{false && screenshot ? (` dans AnalysisWindow          → 2 failed (desktop + mobile)
pnpm build:packages && tsc -p apps/api --noEmit                 → 0 erreur
npx biome check (3 fichiers)                                     → 0 erreur
```

| Fonction                              | Code présent | Test exécuté | Test réussi | Parcours vérifié           | Production vérifiée |
| ------------------------------------- | ------------ | ------------ | ----------- | -------------------------- | ------------------- |
| Événement `view` dans le flux         | oui          | oui          | oui         | API (renderer injecté)     | NON VÉRIFIÉ         |
| Aucune image sans renderer            | oui          | oui          | oui         | API                        | NON VÉRIFIÉ         |
| Affichage de la photo dans le panneau | oui          | oui          | oui         | E2E desktop + mobile       | NON VÉRIFIÉ         |
| Une ligne par famille de contrôles    | oui          | oui          | oui         | API                        | NON VÉRIFIÉ         |
| Capture réelle par Chromium           | oui          | oui          | oui         | navigateur réel (test API) | NON VÉRIFIÉ         |

## Limites nommées

- Le E2E ne prouve pas la capture Chromium : il prouve que **le client affiche** l'image
  reçue. La capture réelle est prouvée séparément par
  `apps/api/test/page-audit-login-browser.test.ts` (Chromium de la machine).
- Les lignes par famille arrivent groupées après la lecture de la page : la mesure est
  synchrone, il n'y a pas de temps réel à découper. Ne pas les présenter comme « en cours ».
- Rien n'est vérifié sur un déploiement de production.

## Suite

1. `journeyRunner` dans l'API : exécuter les parcours FLOW pendant un scan et publier
   leurs étapes (le seul vrai temps long à montrer en direct).
2. IA branchée sur les étapes et `scenario-spec.ts`.
3. T2 (`findConfigFile`) et T3 (classes CSS orphelines) restent à faire.

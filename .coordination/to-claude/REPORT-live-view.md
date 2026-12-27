# Vue en direct : la vraie page, pas un cadre vide — LIVRÉ (tranche 1)

Date : 2026-12-14. Agent : Buffy. Autorisation utilisateur : travail sur les moteurs.

## Le problème

Le panneau affichait un `<iframe>` sur l'adresse scannée. Presque tous les sites
interdisent le cadre (`X-Frame-Options`, `frame-ancestors`) : le client voyait un
rectangle vide. Le flux ne transportait aucune image.

## La chaîne livrée

| Fichier                                                   | Changement                                                                                                                                                     |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core/src/page-scan.ts`                          | `PageRenderer.render` peut renvoyer `screenshot` ; `ScanResult` le porte. La photo n'est pas liée à `renderedIsRicher` : une page déjà lisible mérite sa photo |
| `apps/api/src/local-renderer.ts`                          | capture JPEG qualité 62, plafonnée à 300 Ko, en `data:image/jpeg;base64,…`                                                                                     |
| `apps/api/src/routes/audits.ts`                           | émet `{ type: "view", url, screenshot }` **avant** le verdict, donc pendant le calcul                                                                          |
| `apps/web/src/lib/scanStream.ts`                          | nouveau callback `onView`                                                                                                                                      |
| `apps/web/src/pages/app/Start.tsx`                        | garde la photo dans l'état `live`                                                                                                                              |
| `apps/web/src/components/app/AnalysisWindow.tsx` + `.css` | affiche la photo (`img.analysis-shot`) ; le cadre devient le repli                                                                                             |

## Preuve

```
pnpm exec vitest run packages/core/test/renderer.test.ts        → 11 passed (3 nouveaux)
  sans le champ `screenshot` dans ScanResult                    → 1 failed (le nouveau test)
pnpm exec vitest run apps/api/test/page-audit-login-browser.test.ts
  → 5 passed, dont « renders the page and returns a picture of it » (Chromium réel,
    data:image/jpeg;base64 vérifié, taille < 400 Ko)
E2E_WEB_PORT=5274 E2E_API_PORT=8888 pnpm test:e2e tests/e2e/analysis-window.spec.ts
  → 6 passed (desktop + mobile)
pnpm build:packages && tsc apps/api                          → 0 erreur
```

| Fonction                              | Code présent | Test exécuté | Test réussi | Parcours vérifié | Production vérifiée |
| ------------------------------------- | ------------ | ------------ | ----------- | ---------------- | ------------------- |
| Photo de page portée par le scan      | oui          | oui          | oui         | unitaire         | NON VÉRIFIÉ         |
| Capture réelle par Chromium           | oui          | oui          | oui         | navigateur réel  | NON VÉRIFIÉ         |
| Événement `view` dans le flux         | oui          | non          | non         | NON VÉRIFIÉ      | NON VÉRIFIÉ         |
| Affichage de la photo dans le panneau | oui          | non          | non         | NON VÉRIFIÉ      | NON VÉRIFIÉ         |

## Limites nommées

- Le flux `view` et l'affichage ne sont pas couverts par un test : la suite E2E démarre
  l'API **sans** renderer (pas de Chromium dans la suite), donc aucune image n'y circule.
  Les deux étages sont typés et compilés, pas prouvés bout en bout.
- `services.renderer` est injecté par `node.ts` seulement : le Worker Cloudflare n'a pas
  de capture. Sans renderer, aucune photo n'est inventée.
- `pnpm build:packages` est nécessaire : l'API consomme `packages/*/dist`. Un `dist`
  périmé donne des erreurs de type (`insertWebhook` / `claimWebhook`).

## Suite, dans l'ordre que tu as fixé

1. Une étape par famille de contrôles, publiée par `scanPage` (six étapes).
2. `journeyRunner` dans l'API : les parcours FLOW s'exécutent pour de vrai pendant un
   scan, et publient leurs étapes.
3. L'IA branchée sur ces étapes et sur `scenario-spec.ts`, en API et via MCP.

# T4 — Fenêtre d'analyse (reprise des ordres de Claude, session du 2026-12-14)

Fichiers à moi : `apps/web/src/components/app/AnalysisWindow.tsx`,
`apps/web/src/pages/app/Start.tsx`, `tests/e2e/analysis-window.spec.ts`,
nouveau `apps/web/src/components/app/AnalysisWindow.css`.

## Constat

- `global.css` ne contient plus aucun style `.analysis-*` : la fenêtre est un bloc
  HTML sans style, posé à la fin de `body` par un portail.
- Aucune fermeture automatique dans `Start.tsx` : le bloc sort de l'écran quand la page
  se remplit des résultats.

## Comportement demandé

- Pendant le scan : panneau **dans la page**, sous le formulaire. Pas de portail, pas de
  `position: fixed`. Rien n'est masqué.
- À la fin : il **reste affiché**. Les étapes se replient en résumé (verdict, échecs,
  avertissements, durée, lien vers le rapport).
- Réduire : un bouton ramène le panneau à une barre d'une ligne ; clic pour rouvrir.
  Échap réduit, sans fermer.
- Fermer : seulement la croix.
- Erreur : panneau ouvert, message réel, bouton « Réessayer ».
- `role="region"`, annonce de fin en `aria-live="polite"`, `prefers-reduced-motion`
  respecté. Retirer « derrière cette fenêtre ».

## Preuve attendue

E2E desktop et mobile, sur ports dédiés :

```bash
E2E_WEB_PORT=5274 E2E_API_PORT=8888 pnpm test:e2e tests/e2e/analysis-window.spec.ts
```

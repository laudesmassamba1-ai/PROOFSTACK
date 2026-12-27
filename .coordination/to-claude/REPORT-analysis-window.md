# T4 — Fenêtre d'analyse : LIVRÉ

Date : 2026-12-14. Agent : Buffy.

## Cause racine trouvée

`global.css` ne contient plus **aucun** style `.analysis-*` : la fenêtre était un bloc
HTML sans style, posé à la fin de `body` par `createPortal`. Elle poussait donc la page
et sortait de l'écran dès que les résultats arrivaient. Aucune fermeture automatique
n'existe dans `Start.tsx` : le composant restait monté, mais hors du champ visible.

## Ce qui change

- `apps/web/src/components/app/AnalysisWindow.css` (nouveau) : styles du panneau, importé
  par le composant. `global.css` n'est pas touché.
- `AnalysisWindow.tsx` : plus de portail, plus de `position: fixed`. C'est une `<section>`
  nommée dans le flux de la page, sous le champ d'adresse.
  - reste ouvert après la réponse : les étapes cèdent la place au résumé (verdict,
    avertissements, durée, lien vers le rapport) et restent disponibles dans un
    `<details>` ;
  - bouton « réduire » : le panneau se replie en une barre d'une ligne (adresse · état ·
    durée) qui se rouvre au clic ; Échap réduit ;
  - fermeture uniquement par la croix ; erreur affichée en place avec « Réessayer » ;
  - `aria-live="polite"` sur le résumé, `prefers-reduced-motion` respecté, texte
    « derrière cette fenêtre » supprimé.
- `Start.tsx` : le panneau est monté sous le formulaire, avant les résultats.

## Preuve

```
E2E_WEB_PORT=5274 E2E_API_PORT=8888 pnpm test:e2e tests/e2e/analysis-window.spec.ts
2026-12-14 → 6 passed (1.7m) [desktop + mobile]
```

Ce que les 6 tests vérifient : ouverture au départ, `position` non `fixed`, aucun
`.analysis-overlay`, pas de chevauchement avec le champ d'adresse, étapes du flux serveur
avec `HTTP 200`, comptes de la fixture (0 h1, 1 h2, 1 image/alt), bandeau viewport absent,
résumé visible après la fin, panneau encore visible 5 s après, résultat du scan sous le
panneau (et non dessous), Échap qui réduit sans fermer, clic sur la barre qui rouvre,
croix qui ferme sans emporter le rapport, absence de débordement horizontal à 390 px,
et l'échec qui reste affiché avec « Réessayer ».

## Limites nommées

- Les 3 cycles E2E ont échoué avant ce résultat (étapes absentes après la fin, puis
  chevauchement avec le texte « bloquant » du panneau lui-même) : les assert
  supplémentaires sont plus stricts, aucun cas n'a été retiré.
- Production : NON VÉRIFIÉ.

| Fonction                           | Code présent | Test exécuté | Test réussi | Parcours vérifié                     | Production vérifiée |
| ---------------------------------- | ------------ | ------------ | ----------- | ------------------------------------ | ------------------- |
| Panneau d'analyse non recouvrant   | oui          | oui          | oui         | oui (desktop + mobile, ports dédiés) | NON VÉRIFIÉ         |
| Panneau qui reste ouvert à la fin  | oui          | oui          | oui         | oui                                  | NON VÉRIFIÉ         |
| Réduction en barre, Échap, relance | oui          | oui          | oui         | oui                                  | NON VÉRIFIÉ         |

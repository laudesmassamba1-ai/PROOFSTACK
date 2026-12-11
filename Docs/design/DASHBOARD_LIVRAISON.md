# Dashboard, graphiques et parcours — livraison du 11/12/2026

Trois manques réels ont été trouvés en regardant l'app tourner, pas en lisant le code :

1. **Les graphiques existaient mais étaient statiques** — des SVG honnêtes, sans survol,
   sans animation, sans lecture de valeur.
2. **Il n'y avait aucune simulation.** Rien ne répondait à « qu'est-ce que j'obtiens ? »
   avant de dépenser un scan.
3. **L'inscription atterrissait sur `/app`**, un dashboard de six murs « NON TESTÉ », alors
   que `/app/onboarding` existait et n'était jamais proposé.

## 1. Les graphiques

`apps/web/src/components/app/charts.tsx` — trois primitives, sans dépendance, dans la
charte (encre `#0b0b0b`, accent `#b3120f`, méta `#5f645d`, angles 0) :

- **`LineChart`** — courbe lissée (Catmull-Rom → Bézier), curseur au survol, lecture de la
  valeur la plus proche du pointeur. Le pointeur décide de l'index, pas l'élément touché :
  une ligne de 2 px est impossible à survoler.
- **`StackedBars`** — une colonne par jour, mesuré en encre et échec en accent, survol et
  focus clavier, entrée en cascade.
- **`RingGauge`** — une proportion unique, lue plus vite qu'une barre.

Trois règles qu'ils tiennent, parce qu'un graphique est l'endroit le plus facile pour
mentir dans un produit qui vend la vérité de ses chiffres :

- **Une valeur absente n'est pas un zéro.** `null` casse la ligne et laisse un trou.
  Dessiner un zéro affirmerait qu'on a mesuré quelque chose et trouvé vide.
- **L'axe part de zéro** par défaut. Un axe tronqué exagère toutes les différences.
- **`prefers-reduced-motion` supprime l'animation**, il ne l'accélère pas.

## 2. Le simulateur

`apps/web/src/components/app/Simulator.tsx`, sur le dashboard. Il répond avec le
planificateur du moteur (`planAnalysis`), pas avec une table locale : changer la cible ou
un module recalcule réellement ce qui tournerait, et nomme les modules refusés avec leur
raison.

Ce qu'il refuse de faire : prédire un score, une durée ou un nombre de constats. Cela
dépend du site, et un simulateur qui les devine serait le mensonge le plus convaincant du
produit.

## 3. Le parcours

`Auth.tsx` : une inscription va sur `/app/onboarding`, une connexion va sur `/app`. Un
`next` explicite gagne toujours. Le dashboard d'un espace sans projet est honnête et c'est
une terrible première impression : les quatre questions sont ce qui le rend mesurable.

## 4. Preuves

| Fonction                 | Code présent        | Test exécuté                                  | Test réussi                                                               | Parcours vérifié   | Production vérifiée      |
| ------------------------ | ------------------- | --------------------------------------------- | ------------------------------------------------------------------------- | ------------------ | ------------------------ |
| Inscription → onboarding | `Auth.tsx`          | `node .qa-dash.mjs 1440` et `390`, 11/12/2026 | Oui : `/app/onboarding`                                                   | Oui, deux largeurs | **ABSENT** : non déployé |
| Simulateur réactif       | `Simulator.tsx`     | même script                                   | Oui : `[5,3,0]` → API `[0,0,3]` → site `[5,3,0]` → module coupé `[4,2,0]` | Oui                | **NON VÉRIFIÉ**          |
| Anneau dessiné           | `charts.tsx`        | même script                                   | Oui : 100×100 px, `strokeDasharray` 314.159                               | Oui                | **NON VÉRIFIÉ**          |
| Colonnes + survol        | `StackedBars`       | `node .qa-charts.mjs 1440` et `390`           | Oui : 12 colonnes, 65×75 px, survol « 24 mesurés · 0 en échec »           | Oui                | **NON VÉRIFIÉ**          |
| Courbe + survol          | `LineChart`         | même script                                   | Oui : tracé 353×9 px, survol « 12-05 100 % »                              | Oui                | **NON VÉRIFIÉ**          |
| Données réelles          | `.qa-seed-runs.mjs` | même script                                   | Oui : 17 exécutions écrites, KPI à 17                                     | Oui                | —                        |
| Suite complète           | —                   | `npx vitest run`, 11/12/2026                  | Oui, 1233 tests / 124 fichiers                                            | —                  | —                        |

Les graphiques sont prouvés avec de vraies lignes dans la base de la stack, pas avec des
valeurs injectées dans le composant : `.qa-seed-runs.mjs` écrit dans
`apps/api/.proofcore/api.db`, et le dashboard les lit comme n'importe quelle exécution.

## 5. Ce qui reste faux

- **Aucun paiement réel** (fournisseur `sandbox`).
- **Rien n'est déployé** : tout est vérifié en local.
- **Le simulateur ne simule pas un scan** : il planifie. Il ne dit pas ce qu'un scan
  trouverait, et c'est délibéré.
- **Pas de comparaison de périodes** ni d'export sur le dashboard.
- **Le texte anglais n'a pas été relu par un anglophone.**
- **`prefers-reduced-motion` est respecté dans le CSS et dans les composants, mais pas
  testé automatiquement** : aucun script ne l'exerce.

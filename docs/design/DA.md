# Direction artistique : encre et rouge

## Ce qui existait

Un instrument d'audit imprimé : encre `#0b0b0b`, papier `#eef0ec`, un seul rouge `#b3120f`, angles droits, Instrument Sans et JetBrains Mono. Le site public était sombre, l'application claire. Passer de l'un à l'autre donnait l'impression de changer de produit.

## Ce qui est décidé

Une seule direction pour le site et l'application. L'encre est le fond par défaut des deux. Le papier reste un thème complet de l'application, et sert de support aux preuves : le rapport d'exemple est une feuille posée sur l'encre.

Le rouge reste l'unique couleur de marque. Il signale l'action et l'échec, et il peint l'objet de l'accueil.

## L'objet

Une forme peinte, rouge, qui change avec le propos.

| Forme                   | Sens                         |
| ----------------------- | ---------------------------- |
| disque                  | WORLD                        |
| arche                   | FLOW                         |
| quart de cercle         | EXIT                         |
| triangle                | FAIL                         |
| barre                   | CLEAN                        |
| contour pointillé, vide | personne n'a encore contrôlé |

Le contour pointillé a le même sens partout : accueil, cartes de modules, score, listes vides.

## Statuts

Une forme et un mot d'abord, la couleur ensuite.

| Statut    | Forme            | Sur encre | Sur papier |
| --------- | ---------------- | --------- | ---------- |
| Réussi    | disque coché     | `#8fd3a9` | `#1d6b40`  |
| Alerte    | triangle         | `#f0bf62` | `#875200`  |
| Échec     | carré barré      | `#ff7059` | `#b3120f`  |
| Non testé | cercle pointillé | `#a7aca5` | `#565b54`  |

## Typographie

Archivo porte les titres (déjà servie depuis `/fonts`, sans nouvel octet ajouté au dépôt), en graisse 800, légèrement étroite. Instrument Sans porte le texte. JetBrains Mono est réservée au code et aux valeurs techniques. Plus aucun libellé en capitales monospace dans les écrans refaits.

| Échelon | Taille                           |
| ------- | -------------------------------- |
| affiche | `clamp(3.4rem, 10.2vw, 10rem)`   |
| titre   | `clamp(2.1rem, 5vw, 4.6rem)`     |
| section | `clamp(1.5rem, 2.4vw, 2.1rem)`   |
| chapeau | `clamp(1.1rem, 1.45vw, 1.35rem)` |

## Mouvement

Cinq durées, trois courbes (`apps/web/src/motion/tokens.ts`, mêmes valeurs que les variables `--dur-*` et `--ease-*`). Seuls `transform`, `opacity` et le dessin de la toile bougent. Avec la réduction des animations, chaque élément s'affiche dans son état final.

## Règles pour la suite

- `global.css` n'est ni supprimé ni réécrit. Les nouveautés vivent dans `v2.css`.
- `QuickDock`, `ProofSeal`, `CardStack` et `AsciiHero` ne sont plus montés sur les écrans refaits. Ils restent dans le dépôt, dépréciés.

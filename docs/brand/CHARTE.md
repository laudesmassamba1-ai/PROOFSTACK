# PROOFCORE : la marque

Le propriétaire a écarté deux familles de logos : le nœud (une fleur, sans rapport avec le produit) et les lettres (P percé, P coché). La marque est un **symbole** et un **mot dessiné**.

## Le symbole : la cible de test

La mire ronde qu'on colle sur une voiture de crash-test, coupée en quatre. Trois quartiers forment la cible. Le quatrième est un curseur qui vise son centre : un navigateur va se servir du logiciel, là où il peut casser.

- Carré de 256 unités, marge de 16, écart de 16 entre les pièces (un pixel sur seize).
- Seul : icône d'onglet, application, attente, résultat d'un scan, ticket de caisse.

## Le mot : neuf lettres faites avec les formes des modules

Disque, arche, quartier, triangle, barre : le produit dessine ses cinq modules avec cinq formes pleines. Les lettres sont taillées dans les mêmes, avec un seul fût et un seul écart. Le O de CORE est le symbole.

- Ne posez jamais le symbole à côté du mot : il y est déjà.
- Hauteur minimale du mot : 14 px. En dessous, le symbole seul.

## Couleurs

Papier `#eef0ec` sur encre `#0b0b0b`, ou l'inverse. Peint en grand, le symbole est rouge : c'est la matière de la marque. Petit, à côté d'un résultat, il garde la couleur du texte. Seul son curseur peut alors devenir rouge, à la fin d'un scan qui contient un échec, et un mot dit toujours la même chose à côté.

## Typographies

| Rôle                                  | Police                       | Licence |
| ------------------------------------- | ---------------------------- | ------- |
| Titres                                | Funnel Display 700           | OFL     |
| Textes                                | Instrument Sans              | OFL     |
| Relevés, adresses, petites étiquettes | Martian Mono, JetBrains Mono | OFL     |

Toutes sont servies par notre domaine (`tooling/scripts/fetch-fonts.mjs`).

## Mouvement

| État                | Ce qui bouge                                                            | Durée            |
| ------------------- | ----------------------------------------------------------------------- | ---------------- |
| Arrivée             | les quartiers se mettent en place, les lettres montent, le curseur vise | 760 ms, une fois |
| Test en cours       | un quartier, puis l'autre, puis le curseur                              | s'arrête seul    |
| Résultat            | le curseur frappe le centre, la cible encaisse                          | 460 ms           |
| Survol de l'en-tête | le curseur recule, prêt à viser                                         | 220 ms           |

Rien ne bouge si la personne a demandé moins d'animations.

## Où c'est écrit

- Dessin : `apps/web/src/components/brand/logoGeometry.ts`, mesuré par `logoGeometry.test.ts`.
- Composants : `Logo.tsx` (`Mark`, `Wordmark`), `LogoMotion.tsx`. Styles : `apps/web/src/styles/brand.css`.
- Fichiers à envoyer : `apps/web/public/brand/` (`word-dark.svg`, `word-light.svg`, `icon.svg`, `avatar.svg`). Pour les régénérer : `node tooling/scripts/brand-assets.mjs`.

## Limites

- Aucune recherche d'antériorité n'a été faite sur ce symbole ni sur ce mot. **NON VÉRIFIÉ** : à confier à un conseil avant tout dépôt.
- PROOFSCORE est une marque américaine déposée en classe 42 : à lui signaler.

# Hub CLI interactif — refonte et câblage (demande utilisateur)

Date : 2026-12-15. Agent : Buffy. Demande directe de l'utilisateur : « une meilleure interface
CLI, plus belle, poussée, compréhensible, avec des animations, plus de fonctionnalités,
synchronisation, modules mieux faits et utilisables ».

## État trouvé

Le hub nouveau (`hub-state.ts`, `hub-render.ts` nouvelle génération, `hub-tui.ts`) n'était
pas câblé : `index.ts` construisait encore `HubTui` avec les anciennes options, et
`packages/cli` ne compilait pas (`HubView` sans `console`, 18 erreurs tsc). `runSelected`
n'était branché sur aucune touche : Entrée sur le board ne faisait rien.

## Livré

| Fichier                   | Changement                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hub.ts`                  | `HubView` inclut `console` (vue d'exécution, hors `HUB_VIEWS`)                                                                                                                                                                                                                                                                                                                                                                           |
| `hub-motion.ts` (nouveau) | fonctions pures : `shimmer`, `bar`, `easeOutCubic`, `introRatio`, `spinnerGlyph`, `formatElapsed`, `formatAge`                                                                                                                                                                                                                                                                                                                           |
| `hub-render.ts`           | thème avec `shade` (5 niveaux), boîtes avec étiquette à droite, cartes module avec comptes réels et barre de score (PASS · WARN · FAIL · SKIP), « no control measured » si tout est ignoré, board avec détail et barre, activité avec barres par module, pipeline de sync en 4 étapes (Config, Token, Report, Cloud) avec connecteurs, aide en panneau défilant, palette en sections (RECENT, VIEWS, familles)                           |
| `hub-tui.ts`              | horloge d'animation unique (80 ms) : shimmer de la marque, barre de chargement, révélation à chaque changement de vue, spinner + chrono ; aide en superposition (`?`, ↑↓, PgUp/PgDn, Esc) ; palette groupée avec récents ; ligne d'aide contextuelle par vue ; sidebar alignée et session (démarré depuis, commandes récentes) ; `Enter` sur le board lance le module ; modules à prompt (`/fail`, `/clean`) reçoivent une espace finale |
| `index.ts`                | câblage réel : `buildHubSnapshot`, thème 256 couleurs (repli ANSI), `refresh` (identité + cloud + snapshot), cloud avec délai max 2,5 s (état `loading`, jamais bloquant)                                                                                                                                                                                                                                                                |

## Preuve

```
npx vitest run packages/cli/test/hub-render.test.ts       → 14 passed (nouveaux)
npx vitest run packages/cli                                → 276 passed (20 fichiers)
npx tsc -p packages/cli/tsconfig.json --noEmit             → 0 erreur
npx biome check (6 fichiers)                               → 0 erreur
```

Pseudo-terminal réel (120×36, xterm-256color) : écran d'accueil, aide (`?`), board, palette
(Ctrl+K), vue Sync, puis Entrée sur WORLD — le module a bien exécuté `proofcore world` et
sa sortie est apparue dans la console. Vérifié sur la sortie texte (ANSI retiré), pas à
l'œil sur une capture couleur.

## Limites nommées

- Les animations sont vérifiées par leurs fonctions pures et par le rendu en pty ; aucun
  test automatisé ne compare des images.
- Deux avertissements biome restent (`width` non utilisé dans `renderAccount`/`renderHelp`,
  signature publique conservée).
- Aucune vérification sur un déploiement réel du binaire publié.

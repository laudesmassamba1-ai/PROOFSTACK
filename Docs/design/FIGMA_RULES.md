# Règles pour passer de Figma au code

À lire avant d'intégrer une maquette Figma dans PROOFCORE, à la main ou avec le serveur MCP Figma.
Relevé dans le code le 2026-12-14. Si ce fichier contredit le CSS, le CSS a raison.

## Déroulé

1. Lire le nœud (`get_design_context`), puis sa capture (`get_screenshot`). Le code renvoyé par
   Figma est une **référence** : il se réécrit avec les classes et composants ci-dessous.
2. Chercher le composant existant avant d'en créer un.
3. Remplacer chaque valeur de la maquette par un jeton. Sans jeton proche, demander plutôt que
   d'écrire une couleur en dur.
4. Écrire les textes en français et en anglais.
5. Comparer à la capture Figma en 1440, 768 et 390 px, en clair et en sombre pour l'espace de travail.

## Pile

React 19, TypeScript, Vite 8, Tailwind 4 (`@tailwindcss/vite`), React Router 8. Pas de Storybook,
pas de fichier Code Connect. Aucune dépendance nouvelle pour une maquette.

## Jetons

Tout est en variables CSS, sans outil de transformation. Trois familles, une par surface :

| Surface | Fichier | Préfixe | Portée |
| --- | --- | --- | --- |
| Commun à toute l'application | `apps/web/src/styles/global.css` | `--da-*`, `--paper`, `--ink`… | `:root`, `[data-theme]` |
| Accueil | `apps/web/src/styles/v2.css` | `--v2-*` | voir le fichier |
| Pages publiques | `apps/web/src/styles/site.css` | `--st-*` | `:root` |
| Espace de travail (`/app`) | `apps/web/src/styles/studio.css` | `--ws-*` | `.app-shell` |

Correspondances utiles :

| Rôle dans Figma | Jeton | Utilitaire Tailwind |
| --- | --- | --- |
| Fond de page | `--background` | `bg-background` |
| Surface, carte | `--surface` | `bg-surface` |
| Texte | `--text-primary` | `text-ink` |
| Texte secondaire | `--text-secondary` | `text-muted` |
| Filet, bordure | `--border` | `border-line` |
| Signal : agit ou échoue | `--accent`, `--danger` | `text-accent`, `text-danger` |

- **Un seul rouge** : `#b3120f` en remplissage (`--da-accent`), `#ff7059` pour du texte sur fond
  sombre (`--da-accent-text`). Jamais décoratif.
- Les cinq modules n'ont pas de couleur propre : un nom, un rang, un objet.
- `--success` et `--warning` sont neutres. Les verdicts d'un scan ont leurs propres teintes, claires
  et sombres : `--v2-pass`, `--v2-warn`, `--v2-fail`, `--v2-untested`. Toujours avec un libellé.
- Angles : droits dans `global.css` (les `rounded-*` y valent 0). L'espace de travail fait
  exception : `--ws-r` (16 px) et `--ws-r-control` (10 px).
- Espacement : `--space-1` à `--space-24`. Durées : `--dur-press` à `--dur-sheet`.
- Le sombre suit `[data-theme="dark"]` sur `<html>`, jamais la préférence du système.

## Typographie

Instrument Sans (`--font-sans`, `--font-display`) pour lire ; Archivo
(`--v2-display`) pour les grands titres de l'accueil et des pages publiques ; JetBrains Mono (`--font-mono`) pour
les données, la CLI et les identifiants. Les polices sont servies par le site : pas de Google Fonts.

## Composants à réutiliser

| Besoin | Où |
| --- | --- |
| Bouton | `components/ui/Button.tsx` : `variant` `primary` ou `ghost`, `size` `sm`, `md`, `lg` |
| Carte, mesure, état, chargement, erreur, vide, champ (application) | `components/app/ui.tsx` |
| Page publique, ouverture, bande, lignes, formulaire | `components/marketing/Site.tsx` |
| Champ (pages publiques) | `components/marketing/Field.tsx` |
| Logo | `components/brand/Logo.tsx` : `Mark`, `Wordmark` |

Chemins relatifs à `apps/web/src/`. Les pages publiques vont dans `pages/`, celles de
l'application dans `pages/app/`.

## Icônes et images

- Icônes : `lucide-react`, importées par leur nom, `size` de 12 à 20. Ne pas exporter de Figma une
  icône que Lucide possède déjà.
- Le logo n'est jamais une image exportée : il se dessine depuis `components/brand/logoGeometry.ts`.
- Images dans `apps/web/public/`, en WebP pour les photos, avec `width`, `height` et `alt`.
- La politique de sécurité (`public/_headers`) refuse toute image, police ou script d'un autre
  site : télécharger les fichiers fournis par Figma, ne jamais garder leur adresse.

## Style et responsive

- Classes CSS préfixées par surface (`st-`, `ws-`, `ob-`), avec Tailwind pour la mise en page.
- Ruptures les plus employées : 640, 767, 900 et 1024 px. Les réutiliser.
- Survol dans `@media (hover: hover) and (pointer: fine)`.
- Toute animation a sa version `prefers-reduced-motion: reduce`.

## Textes

Par `useI18n()` (`apps/web/src/i18n/`), français et anglais ensemble. Vouvoiement, phrases
courtes. Le produit s'écrit **PROOFCORE**. Ne pas reprendre de la maquette un chiffre, un client ou
un avis qui n'existe pas. Ne jamais écrire « sécurisé » ou « conforme ».

## Terminé quand

Le rendu correspond à la capture aux trois largeurs, `npx tsc --noEmit -p apps/web` et `npx biome
check` passent, et un test couvre le parcours ajouté (voir `AGENTS.md`).

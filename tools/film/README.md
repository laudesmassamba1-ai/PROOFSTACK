# Film, boucle et bannières de PROOFCORE

Projet Remotion autonome. Il ne fait pas partie de l'espace pnpm et n'ajoute rien au produit.

## Installer

```bash
cd tools/film
pnpm install --ignore-workspace --config.strict-dep-builds=false
```

Il faut `ffmpeg` et les polices Noto Sans, Noto Sans Arabic et Noto Sans CJK SC (le nom tapé mélange trois écritures). Les polices du site sont copiées depuis `apps/web/public/fonts` à chaque rendu. Remotion télécharge son navigateur une fois, dans `node_modules/.remotion`.

## Rendre

```bash
pnpm studio                                        # aperçu
bash scripts/render.sh stills film 60,530,1019     # images à regarder, dans out/stills
bash scripts/render.sh banners                     # apps/web/public/og
bash scripts/render.sh loop                        # apps/web/public/film/visite.{mp4,webm,jpg}
bash scripts/render.sh film                        # apps/web/public/film/proofcore-fr.{mp4,webm,jpg}
bash scripts/render.sh all
rm -rf out                                         # masters et images de contrôle
```

Un seul onglet à la fois (`--concurrency=1`) : 8 Go de mémoire suffisent.

## Où changer quoi

| Fichier            | Contenu                                                        |
| ------------------ | -------------------------------------------------------------- |
| `src/Film.tsx`     | le film ; `T` donne les images clés de la visite                |
| `src/Loop.tsx`     | la boucle de la page Produit                                   |
| `src/Banners.tsx`  | les images de partage                                          |
| `src/DemoSite.tsx` | le site d'exemple, inventé et marqué « Exemple »                |
| `src/Paint.tsx`    | la matière peinte ; suit `apps/web/.../landing/PaintStage.tsx` |

Le logo et les petites formes sont importés de `apps/web/src/components/brand`.

## Licence de Remotion

Gratuite pour un particulier, une organisation à but non lucratif ou une entreprise de trois employés au plus, y compris pour un usage commercial. Au-delà, une licence d'entreprise est obligatoire. Texte exact : `node_modules/remotion/LICENSE.md`. Le script ne passe aucune clé.

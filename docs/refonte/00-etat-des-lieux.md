# État des lieux — 14 décembre 2026

Base mesurée : commit `9cf9242` (branche `master`), dans un clone neuf, avec une base en mémoire.
La production (`proofcore.online`) sert la même interface.

## Verdict

Le socle est sain. Le lancement est bloqué par le parcours, les pages légales et un redesign
non commité qui casse l'application.

| Sujet                                 | Mesure                                                                                                                            | Preuve                                      |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Typecheck, clone neuf                 | réussi                                                                                                                            | `pnpm typecheck`, sortie 0                  |
| Tests                                 | 1387 réussis, 1 ignoré, 140 fichiers                                                                                              | `pnpm test`, 202 s                          |
| Lint                                  | 29 erreurs, 27 avertissements                                                                                                     | `pnpm lint`, sortie 1                       |
| CI                                    | rouge sur toutes les exécutions récentes, arrêtée à l'étape lint                                                                  | `gh run view 49076445759`                   |
| Sauvegarde D1                         | en échec ; le dépôt n'a aucun secret GitHub configuré                                                                             | `gh run view 49135516223`, `gh secret list` |
| Débordement horizontal                | aucun à 320, 390, 768 et 1440 px, 54 routes                                                                                       | `preuves/crawl.mjs`                         |
| Erreurs console                       | `/download` (attributs SVG) et `/app/admin` (503)                                                                                 | idem                                        |
| axe, graves ou critiques              | contraste (84 cas sur 108 visites), zones défilantes sans focus (9), champ sans étiquette `/app/files` (2), cible trop petite (1) | idem                                        |
| Lighthouse mobile, Home en production | performance 70 à 73, accessibilité 98, LCP 1,1 s, TBT 1,1 à 1,5 s, CLS 0                                                          | 3 passages, Lighthouse 13.8.0               |
| Dépendances                           | 125 avis : 4 critiques, 54 élevés                                                                                                 | `pnpm audit`                                |
| Secrets dans l'historique             | 35 alertes gitleaks : 34 dans des tests, 1 dans `.qa-progress.mjs`, à relire une par une                                          | gitleaks 8.30.1                             |

## Parcours du jury, mesuré sur mobile (390 px)

| Critère                      | Résultat                                                                   |
| ---------------------------- | -------------------------------------------------------------------------- |
| Comprendre en 5 s            | PARTIEL : le titre est clair, « pour qui » n'est pas dit                   |
| Scan sans compte en 60 s     | **ABSENT** : le bouton de la Home mène à `/signup`                         |
| Compte en moins d'une minute | VÉRIFIÉ en local : 5 s, arrivée sur `/app/start`                           |
| Verdict lisible              | PARTIEL : environ 10 s, mais identifiants bruts (`csp`, `hsts`, `offense`) |
| Plusieurs essais             | **BLOQUÉ** au 3ᵉ scan par l'offre payante                                  |
| Mot de passe oublié          | NON VÉRIFIÉ : aucun envoi d'e-mail réel n'a pu être testé                  |

## Travail non commité trouvé dans le dépôt (44 fichiers)

Deux blocs indépendants :

1. **File de scans et quota gratuit** (`apps/api`, migration 0032). Typecheck propre, 82 tests
   ciblés réussis. À conserver.
2. **Redesign « Mission Control »** (`global.css`, Home, Nav, Produit, Vue d'ensemble, logo).
   `global.css` passe de 17 580 à 3 829 lignes : les pages `/app` perdent leur mise en page.
   La Home affiche des chiffres inventés (12,847 sites, 342,156 constats, 94.2 %).
   À ne pas publier. Voir `preuves/p0-commite-vs-non-commite.jpg`.

Rien n'a été modifié ni supprimé dans cet arbre : la refonte vit dans un worktree séparé.

## Constats externes de novembre, revérifiés

| N°                           | État au 14 décembre                                                                                                                     |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Typecheck sur clone neuf  | Corrigé. La CI est rouge pour une autre raison : le lint                                                                                |
| 2. Paquet npm                | Partiel : npm est en 0.6.0, le dépôt en 0.6.3. Le compte mainteneur diffère toujours                                                    |
| 3. Téléchargement et CSP     | Corrigé : plus d'appel à api.github.com                                                                                                 |
| 4. Contradictions            | Persistent : nombre de tests, `proofcore.dev` par défaut, anciens hôtes encore en ligne, `ARCHITECTURE.md` nie la vérification d'e-mail |
| 5. Premier lancement du CLI  | Persiste : 517 lignes, 234 SKIP, code 2. `--login-password` est désormais refusé                                                        |
| 6. Configuration des modules | À réévaluer : un éditeur existe sur `/app/projects/:id/config`, non testé ici                                                           |
| 7. Clé d'IA personnelle      | Partiel : un fournisseur géré par le serveur existe ; non vérifié en production                                                         |
| 8. Hygiène                   | Partiel : e-mail et index retirés. Restent 11 scripts `.qa-*.mjs`, `logo.zip`, `visual-audit.tmp.mjs`                                   |
| 9. Pages légales             | Persiste : encadré « À compléter avant publication commerciale » visible en production                                                  |
| 10. OFFENSE                  | Les sondes actives exigent une preuve de propriété dans le code. La Home annonce encore 5 modules                                       |

## Design et textes

- L'accent actuel est le rouge, sur fond papier ou noir. Le brief demande la menthe `#78E3CB`.
- Le logo actuel est un nœud à quatre bras. Le « P » à trois couches du brief n'est plus dans le site.
- 198 variables CSS, 1 410 classes, 415 couleurs en dur, 65 styles en ligne, 1 154 textes
  bilingues écrits dans les composants au lieu du dictionnaire, 19 fichiers inutilisés (knip).
- Tutoiement et vouvoiement mélangés (« Colle l'adresse de ton site », « Créez votre compte »).
- Le pied de page contient un bloc de mots-clés (« vibecode · hack éthique · testeur app ») :
  mauvais pour la crédibilité et pour le référencement.
- `/docs`, `/changelog` et `/security` sont en grande partie en anglais en mode français.
  `/product`, `/support`, `/app/interact`, la Home et les pages légales gardent du français en mode anglais.
- Les références de `ref_visuelles/` sont hétérogènes (violet, 3D chromée, photo). Plusieurs
  contredisent les interdits du brief ; `regarde.png` et `z3.png` sont les seules exploitables,
  pour leur typographie massive et leur humour.

## Ce qui n'a pas été vérifié

Cette phase n'a **pas** couvert : la relecture ligne par ligne de `apps/web/src` (remplacée par
des recherches ciblées, knip et des comptages), le parcours complet au clavier, les états hors
ligne et erreur page par page, la bascule sombre/clair, l'application de bureau, chaque commande
du CLI, l'envoi réel d'e-mails et les paiements.

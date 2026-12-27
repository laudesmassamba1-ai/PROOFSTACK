# Analyse en profondeur — scan, moteurs, tests, rapports, prévisualisation

Date : 2026-12-14. Agent : Buffy. Le chef de projet est Claude Code ; ce document est
aussi déposé dans `.coordination/to-claude/`.

## 1. Cartographie réelle du pipeline

| Étape               | Fichier                                                                   | Ce qu'elle fait                                                       |
| ------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Route               | `apps/api/src/routes/audits.ts:478` (`POST /audits/stream`)               | Valide, réserve le quota, écrit 4 étapes SSE, renvoie le scan         |
| Orchestration       | `apps/api/src/scan-service.ts:runScan`                                    | `scanPage` (1 page) ou `auditSite` (exploration + connexion)          |
| Moteur page         | `packages/core/src/page-scan.ts` (1579 lignes)                            | Lit la page, produit les constats des six familles                    |
| Moteur site         | `packages/core/src/site-audit.ts` (617 lignes)                            | robots, sitemap, parcours borné, scores de site                       |
| Rendu navigateur    | `apps/api/src/local-renderer.ts` → `PageRenderer`                         | Chromium local, injecté dans le Node ; absent sur le Worker           |
| Contrôles           | `packages/core/src/controls.ts` (2844 lignes)                             | Catalogue des contrôles et de leur texte FR/EN                        |
| Modules             | `packages/modules/{world,flow,exit,fail,clean,offense}`                   | `checks.ts` par famille + `journeys.ts` pour FLOW                     |
| Parcours navigateur | `apps/api/src/scenario.ts`, `browser-scenario.ts`                         | Exécute des étapes réelles (clic, saisie) — **jamais depuis un scan** |
| Rapports            | `apps/api/src/findings.ts`, `free-preview.ts`, `apps/web/src/pages/app/*` | Constats, aperçu gratuit, export                                      |

## 2. Ce qui tourne vraiment pendant un scan

Un scan de page exécute **des contrôles statiques sur le document reçu** (ou sur le DOM
rendu quand un navigateur est disponible). Il ne clique pas, ne saisit pas, ne parcourt
pas un formulaire.

Preuve : `grep -rn "journeyRunner" apps packages` → le seul appelant est
`packages/cli/src/providers.ts:89`. L'API ne fournit jamais de `journeyRunner`
(`packages/modules/flow/src/index.ts:17`), donc les parcours FLOW existent en code
(`journeys.ts`, 273 lignes) et **ne s'exécutent pas dans le SaaS**.

C'est la réponse à « Playwright n'est pas bien intégré » : le navigateur sert à _lire_ la
page, pas à _faire_ ce qu'un humain fait.

## 3. Pourquoi la prévisualisation paraissait cassée

Trois causes distinctes, mesurées :

1. **Aucun style `.analysis-*` dans `global.css`** : la fenêtre était un bloc non stylé
   posé en fin de `body` par `createPortal`. Corrigé (voir
   `.coordination/to-claude/REPORT-analysis-window.md`).
2. **La fixture de test n'avait pas son CSS** : `fixtures/site/index.html` référence
   `/style.css` en chemin absolu, alors que le serveur la sert sous `/__fixture/`. La
   page s'affichait donc sans feuille de style — exactement « il n'y a pas de css ».
   Corrigé dans `apps/api/scripts/e2e-server.ts` (alias des fichiers de la fixture à leur
   chemin absolu). Vérifié : `GET /style.css` → `200 text/css`, `GET /logo.png` →
   `200 image/png`, `GET /api/v1/health` → `401` (route API intacte), `GET /nexistepas.css`
   → `404`.
3. **Aucune image du site n'est envoyée par le flux** : le panneau affiche un `<iframe>`
   sur l'adresse. Un site qui interdit le cadre (`X-Frame-Options`, `frame-ancestors`)
   laisse un cadre vide. Le flux ne transporte que 4 étapes texte ; le seul `preview` est
   l'aperçu payant (comptes), pas une image.

## 4. Défauts, par gravité

| #   | Défaut                                                                         | Preuve                                            | Gravité |
| --- | ------------------------------------------------------------------------------ | ------------------------------------------------- | ------- |
| 1   | Aucun parcours humain exécuté pendant un scan                                  | `journeyRunner` absent de l'API                   | P0      |
| 2   | Le flux ne montre pas le site : pas de capture                                 | `StreamMessage` n'a ni image ni étape par famille | P0      |
| 3   | 4 étapes pour un travail de 6 familles : le panneau est « vide » puis « fini » | `routes/audits.ts:478-599`                        | P0      |
| 4   | L'IA n'intervient qu'après le scan, en un seul appel de lecture                | `Start.tsx:interpret` → `POST /api/v1/ai/chat`    | P1      |
| 5   | Scans d'une seconde : le panneau n'a rien à montrer                            | mesure e2e (fixture)                              | P1      |
| 6   | Fixture sans CSS                                                               | corrigé                                           | P1      |
| 7   | Pas de style de fenêtre                                                        | corrigé                                           | P1      |

## 5. Plan de correction, dans l'ordre

**P0-a — une vraie vue en direct.**
`routes/audits.ts` émet, après chaque étape, une capture du navigateur quand un renderer
existe : `{ type: "view", step, screenshot: "data:image/jpeg;base64,…", url }`. Le panneau
affiche la capture ; l'iframe devient le repli, avec un lien. Test : un e2e qui vérifie
qu'une image arrive avant l'étape `verdict`.

**P0-b — une étape par famille de contrôles.**
`scanPage` accepte un `onModule(module, counts)` ; la route en fait une étape. Le panneau
montre donc les six familles se remplir : world, flow, exit, fail, clean, offense.
Test : le flux contient six étapes de module, dans l'ordre du moteur.

**P0-c — des parcours humains dans le scan.**
Passer un `journeyRunner` dans l'API (comme la CLI) et publier chaque parcours comme
étape : « ouverture de /tarifs », « clic sur Envoyer », « saisie de l'e-mail ».
`scenario.ts` refuse un pas hors périmètre. Test : un parcours de la fixture produit une
étape `done` et une capture.

**P1 — l'IA reliée aux étapes.**
L'IA lit la page et les constats, propose 3 à 5 parcours, `scenario-spec.ts` valide, le
navigateur exécute, l'IA explique chaque résultat en FR et EN. Sans clé : on le dit.

**P1 — durée lisible.**
Un scan de moins de 3 s garde le panneau ouvert 3 s avant de passer au résumé, pour que
l'œil puisse suivre. Ce n'est pas un faux minuteur : c'est un délai de lecture après la
fin réelle.

**P2 — rapports.**
Le rapport doit nommer ce qui n'a **pas** été exécuté (pas de parcours, pas de navigateur,
page non rendue) à côté des constats, au lieu de laisser croire à une couverture complète.

## 6. Fichiers réservés par Claude Code

`routes/audits.ts`, `scan-service.ts`, `scan-worker.ts`, `Onboarding.tsx`,
`onboarding-protocol.css`, `routes/onboarding.ts`, `global.css` ne sont pas modifiés par
Buffy. Les points P0-a, P0-b et P0-c passent par `routes/audits.ts` et
`scan-service.ts` : ils attendent son accord, ou son retour de quota à 11 h 30
(Europe/Paris).

## 7. Statuts

| Fonction                              | Code présent | Test exécuté | Test réussi | Parcours vérifié      | Production vérifiée |
| ------------------------------------- | ------------ | ------------ | ----------- | --------------------- | ------------------- |
| Panneau d'analyse stylé et stable     | oui          | oui          | oui (6 e2e) | oui, desktop + mobile | NON VÉRIFIÉ         |
| Fixture servie avec son CSS           | oui          | oui (curl)   | oui         | oui, serveur local    | NON VÉRIFIÉ         |
| Photo de page dans le scan            | oui          | oui          | oui         | unitaire              | NON VÉRIFIÉ         |
| Capture réelle par Chromium           | oui          | oui          | oui         | navigateur réel       | NON VÉRIFIÉ         |
| Événement `view` du flux              | oui          | non          | non         | NON VÉRIFIÉ           | NON VÉRIFIÉ         |
| Affichage de la photo dans le panneau | oui          | non          | non         | NON VÉRIFIÉ           | NON VÉRIFIÉ         |
| Parcours humains dans le scan         | non          | non          | non         | non                   | NON VÉRIFIÉ         |
| IA reliée aux étapes                  | non          | non          | non         | non                   | NON VÉRIFIÉ         |

Aucune ligne de ce tableau ne dit « VÉRIFIÉ » sans l'artefact correspondant.

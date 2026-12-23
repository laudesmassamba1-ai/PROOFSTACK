# Deux pannes trouvées et corrigées sur master — à lire avant de toucher aux styles ou aux scans

Deux commits sur `master`, chacun avec son test. Rien de la refonte `redesign/v2` n'a changé.

## 1. La feuille de style globale avait été amputée dans le travail non commité

À mon arrivée, `apps/web/src/styles/global.css` faisait 80 554 octets contre 375 026 dans
`HEAD` : **16 432 lignes supprimées, 1 802 sélecteurs perdus sur 1 827**. Le même accident
avait déjà eu lieu le 17 novembre (commit `2cccf03`, 3 284 lignes → 13).

Conséquences réelles, vues dans un navigateur :

- `/app` s'affichait en colonne sans style, un arc noir géant par-dessus la page ;
- `.app-topbar` mesurait **1 653 px** de haut au lieu de 54 ;
- une icône `notif-bell` de 20 px mesurait **1 463 px**.

La suite restait verte : Tailwind compile une feuille vide sans se plaindre, et aucun test
ne regardait le CSS. J'ai restauré `global.css` depuis `HEAD`, ainsi que
`apps/web/package.json` et `pnpm-lock.yaml` (les deux paquets `@fontsource-variable/*`
avaient été retirés des dépendances pendant que `global.css` continuait de les importer,
donc `pnpm install` ne les posait plus et Vite refusait de démarrer).

**Si tu réécris `global.css`, `package.json` ou le lockfile**, vérifie
`wc -c apps/web/src/styles/global.css` (≈ 375 000) et `git diff HEAD --stat`. Un fichier à
80 Ko n'est pas une simplification, c'est une perte.

Garde-fou ajouté : `apps/web/src/lib/globalStyles.test.ts` (4 tests). Vert sur la vraie
feuille, 4/4 rouges sur une feuille amputée. Il vérifie le volume, le cadre, les tables, les
cartes des dashboards et le texte de l'assistant. Même test porté sur `redesign/v2`.

## 2. Le scan contournait le service injecté (`runScan`)

En extrayant `runScan` dans `scan-service.ts`, l'appel à `services.scan` a été remplacé par
un appel direct à `scanPage` importé. La couture d'injection était morte :

- la suite remplaçait `services.scan` pour rester hors ligne, et chaque scan partait quand
  même sur le vrai Internet ;
- elle passait tant que le réseau répondait, et échouait sur
  `Could not reach example.com: fetch failed` dès qu'il ne répondait pas.

C'est ce qui a produit le rouge intermittent `durable scan limit > shares the hourly counter
between two app instances` (scan 1 → 502). Ce n'était pas du bruit : le test protégeait un
comportement réel, la couture qu'il croyait emprunter n'existait plus.

Sondé avant/après sur la même requête : `called: 0` avec un appel réseau réel qui répond 201,
puis `called: 1` avec le 502 portant le message injecté. `runScan` reçoit désormais le scan en
paramètre (`services.scan` par défaut) et les deux appelants le passent. Test ajouté dans
`page-audits.test.ts` : il rougit (`expected +0 to be 1`) si l'appel direct revient.

## État mesuré après les deux correctifs

- `master` : `tsc` web et api 0 erreur ; `vitest run` **153 fichiers, 1 486 tests passés,
  1 ignoré, 0 échec** ; `vite build` OK ; `/app` après un vrai scan : en-tête 54 px, cloche
  15 px, compteurs à jour (« RUNS 1 · PASSED CASES 25 »).
- `redesign/v2` : la feuille y est saine (371 089 octets, identique à `HEAD`) ; seul ajout,
  le même garde-fou de styles. Suite complète : **186 fichiers, 1 730 tests passés, 1 ignoré,
  0 échec** (1 724 avant le garde-fou).

## Ce que je n'ai pas touché

- `apps/api/src/store/app-store.ts`, `Overview.tsx`, `Home.tsx`, `audits.ts` (hors ma ligne) :
  travail de refonte en cours, pas à moi. Le `audits.ts` committé ne contient que le
  passage de `services.scan`.
- Rien de réservé côté `redesign/v2` (visit, page-scan, controls, audits, scan-service,
  Start.tsx, studio.css).

# Paywall et conversion — livraison du 10/12/2026

L'onboarding existait déjà (`apps/web/src/pages/app/Onboarding.tsx`, six écrans, catalogue
serveur, checkout vérifié, instrumentation). Ce qui manquait n'était pas le parcours
d'entrée : c'était **le mur**. Les refus de quota partaient en anglais brut avec un bouton
« Réessayer » qui ne pouvait que rééchouer, et `.scan-paywall` — le mur déjà écrit dans
Start et Scan — n'avait **aucune règle CSS**, donc s'affichait comme du texte nu.

Ce document décrit ce qui a été ajouté, et ce qui reste faux.

> **Mise à jour du 12/12/2026 — le catalogue a changé, ce document est daté.**
> Les exemples de prix ci-dessous (15 $, Studio, etc.) sont des traces du 10/12, pas
> l'offre courante. Depuis le commit `4f0efcc`, l'offre publique est Starter 5 $ /
> Developer 9 $ / Team 29 $ / Agency 99 $ (XOF 3 300 / 5 900 / 19 000 / 65 000), paiement
> annuel = dix mois, Enterprise 299 $ sur devis et non listé. Vérifié en production le
> 12/12/2026 : `curl https://proofcore.online/api/v1/plans` renvoie ces cinq clés
> (`enterprise` avec `publiclyAvailable: false`) et la page `/pricing` rend quatre
> forfaits aux prix 5/9/29/99 $ (Playwright, 1 280 px). Le Worker `proofcore-api` a été
> déployé pour cela ; l'image VPS seule ne sert pas l'API publique (voir
> `docs/deployment/VPS_RUNBOOK.md` §3.9.1).

## 1. Ce qui a été construit

### Le paywall contextuel

`apps/web/src/lib/paywall.ts` — décide si une erreur est un paywall, et produit la phrase.
Pur, testé, sans dépendance au rendu.

Six codes serveur portaient déjà `requiredPlanKey` dans leurs `details` et aucun n'était
lu côté web : `quota_exhausted`, `project_limit_reached`, `workspace_limit_reached`,
`free_analysis_used`, `ai_audit_quota_exhausted`, `plan_required`.

Deux refus explicites, qui sont le cœur du module :

- **`limit: -1` ne produit pas de paywall.** Un gate qui refuse avec un quota illimité est
  un bug amont ; demander de l'argent là facturerait une limite qui n'existe pas.
- **Une erreur sans code de plan ne produit pas de paywall.** Un mur sur un 401 ou une
  panne réseau apprend à ne plus croire l'écran, ce qui coûte plus cher que le quota raté.

`apps/web/src/components/app/Paywall.tsx` — le rendu. Lit `GET /api/v1/plans` pour le nom
et le prix (jamais de prix codé en dur), affiche `used / limit` tels que le serveur les a
envoyés, et n'invente aucun chiffre quand le serveur n'en a pas donné.

Branché dans `Start.tsx` et `Scan.tsx` : paywall si c'est une limite, `ErrorState` sinon.

### L'essai gratuit, enfin exposé

`plan.trialDays` (14 jours) et `CheckoutService.startTrial` existaient depuis le début.
Aucune route ne les exposait : l'essai était un nombre dans un catalogue sur lequel
personne ne pouvait agir.

`POST /api/v1/billing/trial` — une route étroite, trois règles :

- **Une fois par espace, à vie.** Le moteur le garantit ; la route traduit le refus en
  `409 trial_already_used` au lieu de prolonger en silence.
- **Aucune carte demandée.** Un essai qui exige un moyen de paiement est un abonnement
  différé, et ce déploiement ne prélève pas automatiquement (SasPay est prépayé).
- **C'est une vraie ligne d'abonnement** (`TRIALING`), donc tous les gates la résolvent par
  le même code que les forfaits payants. Rien n'est traité à part en aval.

Offert aux deux endroits où l'intention est maximale : le mur lui-même, et la page de
facturation (seulement quand l'espace n'a pas déjà accès et que le catalogue annonce un
essai — sinon le bouton serait refusé par le serveur).

### Le CTA mène quelque part

`/app/billing?plan=<clé>` met en avant et fait défiler jusqu'au forfait recommandé. Sans
ça, le mur envoyait vers un catalogue à relire.

### Le CSS manquant

`.paywall*` et `.scan-paywall*` sont dessinés dans la charte existante : angles 0, filet
d'encre à gauche, mono majuscules pour les étiquettes. Aucun dégradé, aucun compte à
rebours, aucun faux compteur — le produit vend la vérité de ses chiffres, un mur qui crie
les contredit.

## 2. Preuves

| Fonction                     | Code présent                              | Test exécuté                                                     | Test réussi                                                                              | Parcours vérifié                                      | Production vérifiée            |
| ---------------------------- | ----------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------ |
| Décision de paywall          | `apps/web/src/lib/paywall.ts`             | `npx vitest run apps/web/src/lib/paywall.test.ts`, 10/12/2026    | Oui, 12 tests                                                                            | —                                                     | **NON VÉRIFIÉ**                |
| Rendu du mur + prix serveur  | `apps/web/src/components/app/Paywall.tsx` | `node .qa-paywall-style.mjs`, 10/12/2026                         | Oui : bordure 3 px, padding, CTA cliquable, identique au bouton de page (9,5 px / 38 px) | Oui, 1440 px                                          | **NON VÉRIFIÉ**                |
| Mur atteint sur quota épuisé | `Start.tsx`, `Scan.tsx`                   | `node .qa-paywall.mjs 1440` et `390`, 10/12/2026                 | Oui : `2 / 2`, forfait, `15,00 $`, 0 px débordement, 0 erreur console hors réseau        | Oui, deux largeurs                                    | **NON VÉRIFIÉ**                |
| Pas de mur hors limite       | `paywallOffer`                            | `node .qa-paywall-negative.mjs`, 10/12/2026                      | Oui : adresse invalide → erreur, hôte injoignable → erreur, jamais de mur                | Oui                                                   | **NON VÉRIFIÉ**                |
| Essai gratuit                | `POST /api/v1/billing/trial`              | `npx vitest run apps/api/test/billing-trial.test.ts`, 10/12/2026 | Oui, 5 tests                                                                             | Oui : « Essai de 14 jours ouvert » dans le navigateur | **ABSENT** : aucun déploiement |
| Essai refusé deux fois       | `CheckoutService.startTrial`              | même commande                                                    | Oui, y compris après annulation                                                          | Oui                                                   | **NON VÉRIFIÉ**                |
| CTA → bon forfait            | `Billing.tsx` (`?plan=`)                  | `node .qa-billing-plan.mjs`, 10/12/2026                          | Oui : Studio et Developer mis en avant correctement                                      | Oui                                                   | **NON VÉRIFIÉ**                |
| Suite complète               | —                                         | `npx vitest run`, 10/12/2026                                     | Oui, 1233 tests / 124 fichiers                                                           | —                                                     | —                              |

La preuve d'échec a été faite : route retirée, 4 des 5 tests de l'essai échouent. Les tests
ne passent pas à vide.

## 3. L'instrumentation du mur — ajoutée le 10/12/2026

Un mur non mesuré est un mur dont on ne saura jamais s'il convertit. Trois événements
fermés s'ajoutent aux sept existants : `paywall_shown` (le dénominateur), `upgrade_clicked`
(le chemin payant), `trial_started` (émis **après** le 201, jamais sur le clic).

**Deux surfaces, deux rapports.** Le mur et l'onboarding partagent une table et un lecteur,
donc ils ne doivent pas partager un espace de noms : un mur affiché sur `/app/start` n'est
pas un écran d'onboarding, et le compter comme tel rendrait les deux rapports faux. La
colonne `surface` (migration `0030`) les sépare. Une ligne sans surface est une ligne
d'ancienne génération et reste une ligne d'onboarding — c'est ce que produisait le seul
écrivain de l'époque ; un backfill serait une supposition déguisée en donnée.

`GET /api/v1/onboarding/metrics` renvoie désormais un bloc `paywall` : `shown`,
`upgradeClicked`, `trialStarted`, `converted` (une session compte une fois même si elle a
pris les deux sorties) et `conversionRate`, qui vaut **null** et non 0 quand le mur n'a
jamais été montré — 0 se lirait « personne ne convertit » alors que la vérité est
« personne n'a été sollicité ».

Un défaut réel a été trouvé par ce test : le mur émettait `paywall_shown` **deux fois**
(un remontage React). Corrigé par un verrou `useRef` qui survit au remontage. Sans la
mesure, ce défaut aurait divisé le taux de conversion par deux en silence.

| Fonction                          | Code présent                             | Test exécuté                                                  | Test réussi                                                                         | Parcours vérifié | Production vérifiée      |
| --------------------------------- | ---------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ---------------- | ------------------------ |
| Événements du mur                 | `lib/funnel.ts`, `Paywall.tsx`           | `node .qa-paywall-events.mjs`, 10/12/2026                     | Oui : 1 `paywall_shown`, 1 `trial_started`, funnel `shown:1, trialStarted:1, 100 %` | Oui, 1440 px     | **ABSENT** : non déployé |
| Séparation des surfaces           | `onboarding-funnel.ts`, migration `0030` | `npx vitest run apps/api/test/onboarding.test.ts`, 10/12/2026 | Oui, 16 tests dont 6 nouveaux                                                       | Oui              | **NON VÉRIFIÉ**          |
| Le mur ne gonfle pas l'onboarding | même                                     | même commande                                                 | Oui : `sessions` reste à 0 après un mur                                             | Oui              | **NON VÉRIFIÉ**          |
| Un mur = un événement             | `Paywall.tsx` (`shownRef`)               | `node .qa-paywall-events.mjs`                                 | Oui, après correction d'un double émission réelle                                   | Oui              | **NON VÉRIFIÉ**          |

Preuve d'échec faite : séparation des surfaces retirée, le test de séparation tombe.

## 4. L'écran d'analyse — ajouté le 10/12/2026

Les chiffres existaient depuis l'instrumentation et personne ne pouvait les voir : ils
n'étaient joignables qu'en appelant l'API à la main, c'est-à-dire jamais. Un tunnel que
personne ne lit n'existe pas.

`/app/funnel` (`apps/web/src/pages/app/Funnel.tsx`) lit `GET /api/v1/onboarding/metrics` et
rend trois blocs : le mur, les écrans d'onboarding, le forfait. Trois règles que l'écran
tient, parce qu'un rapport de conversion est facile à rendre malhonnête :

- **Chaque taux affiche son dénominateur.** « 3 essais » n'est pas un résultat ; « 3 sur 12
  qui ont vu le mur » en est un.
- **Un taux nul n'est pas un zéro.** Quand personne n'a vu le mur, l'écran le dit en mots
  et n'imprime pas `0 %`, qui se lirait « personne ne convertit ».
- **Les deux surfaces restent séparées.** Le mur et l'onboarding répondent à des questions
  différentes ; les mélanger rend les deux faux.

L'entrée de navigation suit la règle du serveur (propriétaire et administrateurs) : une
entrée qui répond 403 apprend aux gens que le produit est cassé. Elle passe par la palette
de commandes et la feuille mobile, et elle est présente en mode Simple comme en Studio —
sans quoi le propriétaire ne la trouvait pas.

| Fonction             | Code présent                  | Test exécuté                                                  | Test réussi                                                                                             | Parcours vérifié   | Production vérifiée      |
| -------------------- | ----------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------ | ------------------------ |
| Écran `/app/funnel`  | `Funnel.tsx`, route, CSS      | `node .qa-funnel.mjs 1440` et `390`, 10/12/2026               | Oui : tunnel vide en mots, puis `Murs 1`, `Essais 1`, `100 % (1 / 1)`, barre dessinée, 0 px débordement | Oui, deux largeurs | **ABSENT** : non déployé |
| Entrée de navigation | `AppLayout.tsx`               | `node .qa-funnel-guard.mjs`, 10/12/2026                       | Oui : la palette du propriétaire contient « Tunnel »                                                    | Oui                | **NON VÉRIFIÉ**          |
| Refus de rôle        | `onboarding.ts` (owner/admin) | `npx vitest run apps/api/test/onboarding.test.ts`, 10/12/2026 | Oui, 19 tests dont 3 nouveaux : membre 403, viewer 403, admin 200, viewer ne peut pas écrire            | Oui (API)          | **NON VÉRIFIÉ**          |

Preuve d'échec faite sur la séparation des surfaces (§3). Le refus de rôle est prouvé côté
API plutôt que dans le navigateur : c'est là qu'on peut créer une vraie ligne de membre, et
c'est le contrat qui compte.

## 5. Ce qui reste faux, et qui doit être dit

- **Aucun paiement réel.** Le fournisseur configuré est `sandbox` ; `paymentAvailable` est
  faux et la caisse l'annonce au lieu de simuler un débit. Aucun credentials SasPay.
- **L'essai n'est pas déployé.** Il est vérifié en local et en test d'intégration, pas en
  production.
- **`ai_audit_quota_exhausted` ne porte pas `requiredPlanKey`.** Le mur s'affiche quand
  même (le forfait le moins cher du catalogue est proposé), mais la suggestion n'est pas
  celle du serveur. À corriger côté `project-intelligence.ts`.
- **Le funnel n'est pas exporté.** L'écran lit la fenêtre fixe de 30 jours ; il n'y a ni
  export CSV, ni comparaison de périodes, ni alerte quand un taux s'effondre.
- **Le texte anglais n'a pas été relu par un anglophone**, comme le reste de la page.
- **`workspace_limit_reached` n'a pas été exercé** dans le navigateur : il demande deux
  espaces, ce que le plan gratuit refuse par construction.

## 6. Ce que je ferais ensuite

1. ~~Un écran d'analyse du funnel~~ **Fait** — `/app/funnel`.
2. Ajouter `requiredPlanKey` à `ai_audit_quota_exhausted` pour que la suggestion vienne du
   serveur partout.
3. Décider si l'essai doit être offert avant ou après le premier scan réussi. Aujourd'hui
   il est offert au moment du blocage, ce qui est le pic d'intention mais aussi le pire
   moment émotionnel.

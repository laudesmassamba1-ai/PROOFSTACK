# Onboarding « protocole » — conception et état

Maquette : `Docs/design/onboarding-exemples/04-protocole.html` (HTML autonome, CSS et JS embarqués).
Parcours automatisé : `node .qa-proto.mjs` (Playwright, `file://`, 1440 et 390 px).

Le parcours va du compte créé au dossier activé, en sept étapes plus deux interstices.
Il ne remplace pas l'onboarding de `/app/onboarding` : c'est la direction à intégrer.

## 1. Le parcours, écran par écran

| #   | Écran          | Ce que l'utilisateur fait                                           | Mécanisme visé                                            |
| --- | -------------- | ------------------------------------------------------------------- | --------------------------------------------------------- |
| 01  | Espace         | Corrige le nom déduit de son adresse, choisit l'échelle de l'équipe | Personnalisation, appropriation, progression offerte      |
| 02a | Rôle           | Une réponse, bascule automatique                                    | Micro-engagement, friction minimale                       |
| 02b | Risque + délai | Désigne ce qui ne doit jamais arriver                               | Définition d'objectif, cohérence avec l'engagement        |
| 03  | Adresse        | Donne l'URL de son app (ou demande un dossier d'exemple)            | Réciprocité, investissement minimal                       |
| 04  | Analyses       | Attend trois secondes, lit deux rapports                            | Réciprocité, concrétude, tâche inachevée (2 / 2 offertes) |
| 05  | Message signé  | Lit une note humaine, datée, tamponnée                              | Pic de fin, humanisation, désarmement de la pression      |
| 06  | Avantages      | Voit les quatre conséquences de son propre constat                  | Traduction en bénéfices, lien avec sa réponse             |
| 07  | 90 jours       | Compare deux trimestres, déplace deux curseurs                      | Aversion à la perte, chiffres qui lui appartiennent       |
| 08  | Forfait        | Reçoit une recommandation justifiée, choisit période et échelle     | Ancrage, défaut personnalisé, transparence du prix        |
| 09  | Caisse         | Relit le total, paie                                                | Confiance : activation sur vérification serveur           |
| 10  | Dossier actif  | Voit trois suites concrètes                                         | Pic de fin, réduction de l'incertitude post-achat         |

Deux règles de structure :

- **Rien n'est facturé avant l'écran 08.** Le prix n'apparaît qu'après la preuve de valeur, jamais avant.
- **Chaque question dit pourquoi elle est posée** (bloc `.pourquoi`), et aucune réponse n'est demandée deux fois.

## 2. Les leviers, et ce qui les étaye

| Levier                                   | Où il est utilisé                                       | Source                                                                                                                                             |
| ---------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Progression offerte (_endowed progress_) | « Compte créé ✓ » pré-coché, barre à 12 % dès l'arrivée | Nunes & Drèze, _Journal of Consumer Research_ 2006 : carte de 10 cases dont 2 déjà tamponnées → 34 % de rédemption contre 19 % pour 8 cases vides. |
| Barre de progression visible             | Rail à sept étapes, compteur « 2 / 2 analyses »         | Sked Social : liste de 4 tâches + barre + première tâche pré-cochée → 3× plus de conversion en payant (Userpilot).                                 |
| Raison de la question                    | Bloc « Pourquoi ces deux questions »                    | Otter Growth Advisory : expliquer la raison augmente la complétion, effet maximal sur les demandes engageantes.                                    |
| Micro-engagements                        | Nom d'espace, rôle, risque, délai                       | Application de respiration : onboarding reconstruit autour d'une question d'objectif → +16,5 % de conversion essai (A/B, oct. 2024–janv. 2025).    |
| Réciprocité                              | Deux analyses réellement produites avant toute offre    | Principe de réciprocité (Cialdini) ; Duolingo fait faire une leçon avant l'inscription.                                                            |
| Tâche inachevée                          | « 2 / 2 utilisées, la troisième demande un dépôt »      | Effet Zeigarnik : une tâche ouverte se rappelle d'elle-même.                                                                                       |
| Message humain signé                     | Note datée, tamponnée, signée de l'équipe               | Supademo : réintroduire un humain dans l'onboarding augmente la conversion (bulle vidéo, neuf actions).                                            |
| Aversion à la perte                      | Frise avant/après sur 90 jours                          | Supademo / Elena Verna : perdre pèse environ deux fois plus que gagner ; d'où l'essai inversé.                                                     |
| Chiffres qui lui appartiennent           | Deux curseurs heures × coût, arithmétique affichée      | Effet IKEA et justification de l'effort : on défend ce qu'on a construit.                                                                          |
| Recommandation justifiée                 | Forfait déduit des réponses, phrase explicite           | Flo : écran d'engagement et offre personnalisée avant le paywall → ~25 % de monétisation (RevenueCat).                                             |
| Cadrage annuel                           | « Annuel · 2 mois offerts », calcul ×10 au lieu de ×12  | Confirmation nudge (Wharton) : la part d'annuel passe d'environ un tiers à près de la moitié.                                                      |
| Sortie de secours                        | « Reprendre plus tard », aucune obligation à l'écran 05 | Réduire la pression augmente la reprise ; l'absence de sortie est un facteur d'abandon.                                                            |

Sources consultées (décembre 2026) :

- https://www.appcues.com/blog/best-user-onboarding-examples
- https://academic.oup.com/jcr/article/32/4/504/1787425 (Nunes & Drèze, 2006)
- https://siliconcanals.com/t-car-wash-loyalty-cards-endowed-progress
- https://userpilot.com/blog/best-user-onboarding-experience
- https://userpilot.com/blog/customer-onboarding-best-practices
- https://brewedinpixels.com/indie-creator-faqs/26-micro-commitments-in-onboarding
- https://applica.agency/case-studies/alux
- https://www.revenuecat.com/blog/growth/fix-onboarding-funnels
- https://supademo.com/blog/saas-onboarding-playbook
- https://www.businessofapps.com/insights/why-gap-between-app-install-and-trial-start-is-the-biggest-lever-most-apps-ignore
- https://knowledge.wharton.upenn.edu/article/how-a-confirmation-nudge-can-make-customers-buy-more
- https://www.userflow.com/blog/onboarding-best-practices
- https://www.racetoscale.com/teardowns/user-onboarding-teardowns

## 3. Ce qui est vrai dans la maquette, ce qui est simulé (historique)

- Dans la maquette HTML, les deux analyses sont **des données de démonstration**, écrites pour l'URL saisie. Chaque rapport porte la mention « analyse de démonstration ». Aucun scan n'est exécuté depuis une page publique — et il ne doit jamais l'être : les requêtes partent du backend. L'application réelle exécute désormais un vrai scan borné (voir §9).
- Les prix (19 / 49 / 129 $) et les contenus de forfaits sont **des placeholders de maquette**. En production, l'écran doit lire `GET /api/billing/plans` et n'afficher que les forfaits renvoyés par le serveur.
- La recommandation est une **règle de démonstration** (échelle de l'équipe, rôle, risque), pas un modèle.
- Le calcul d'exposition est **une multiplication assumée** entre deux valeurs choisies par l'utilisateur. Le texte le dit : ni prédiction, ni devis.
- Le paiement est **simulé** : aucun débit, aucun appel SasPay.

Aucune fausse rareté, aucun faux compteur d'utilisateurs, aucun témoignage inventé, aucun prix barré. Ces leviers-là sont écartés volontairement : ils convertissent vite et détruisent la confiance, qui est précisément le produit.

## 4. État de livraison de la maquette — 10/12/2026 (historique)

| Fonction                           | Code présent        | Test exécuté                          | Test réussi                                  | Parcours vérifié                                            | Production vérifiée                                         |
| ---------------------------------- | ------------------- | ------------------------------------- | -------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------- |
| Parcours complet 7 étapes + caisse | Oui (maquette HTML) | Oui, `node .qa-proto.mjs`, 10/12/2026 | Oui, 2 largeurs, 0 erreur JS                 | Oui, `file://` en 1440 et 390 px, jusqu'à « dossier actif » | Non — **NON VÉRIFIÉ** (aucun déploiement de cette maquette) |
| Analyse adaptative selon le risque | Oui                 | Oui, même script                      | Oui, 2 rapports, compteur 2 / 2              | Oui (URL factice)                                           | **ABSENT** côté produit : aucun endpoint de scan branché    |
| Recommandation de forfait          | Oui — `recommendPlanKey` (app), règle locale (maquette) | Oui, `onboardingMetrics.test.ts` + `node .qa-onboarding-app.mjs`, 10/12/2026 | Oui, Starter / Developer / Team / Agency | Oui dans l'app (10/12, local) | **PARTIEL** : catalogue vérifié en prod le 12/12, parcours onboarding non rejoué en prod |
| Caisse SasPay                      | Oui — `checkout/start` branché (sandbox) | Oui, même script                  | Oui, 201 puis `entitled`                     | Oui (sandbox)                                               | **PARTIEL** : provider sandbox, aucun credential SasPay réel |

Mesures relevées par le script : 0 erreur JavaScript, 0 px de débordement horizontal aux deux largeurs, total recalculé à 7 200 $ pour 18 h × 400 $, passage au forfait annuel à 490,00 $.

## 5. Ce qu'il reste à brancher

1. ~~`/app/onboarding` : reprendre les étapes, textes FR et EN, validation côté serveur des réponses.~~ **Fait** — voir §7.
2. ~~`GET /api/billing/plans` : source unique des noms, prix et contenus ; retirer les placeholders.~~ **Fait** — `GET /api/v1/plans`, aucun prix codé en dur.
3. ~~`checkout/start` : redirection si `checkout_url` non vide, activation seulement après vérification serveur.~~ **Fait** — l'intent porte sa clé d'idempotence côté serveur (`checkoutIntentSchema`).
4. L'analyse : endpoint backend qui reçoit une URL, la valide, limite le débit et renvoie des constats datés. Jamais d'appel depuis le navigateur.
5. Instrumentation : complétion par étape, abandons, acceptation de la recommandation, part d'annuel, `checkout_started`, `payment_verified`.

## 6. Décisions à trancher

- **Signature du message d'accueil** : la maquette signe « L'équipe Kichub ». Le produit s'appelle PROOFCORE ; si la signature doit être « L'équipe PROOFCORE », c'est une ligne à changer dans l'écran 05.
- ~~**Prix et codes de forfaits** : à reprendre du catalogue serveur.~~ **Fait le
  12/12/2026** — `GET /api/v1/plans` sert Starter / Developer / Team / Agency (Enterprise
  masqué) et les prix 5 / 9 / 29 / 99 $, 3 300 / 5 900 / 19 000 / 65 000 XOF. Vérifié en
  production par `curl` ; les prix de la maquette HTML restent des traces historiques.
- **Nom de l'espace** : déduit de l'adresse dans la maquette ; dans l'app, le déduire de l'email ou du domaine du compte, sans jamais écraser une saisie.

## 7. Intégration dans l'app — version 6 écrans du 10/12/2026 (historique)

L'écran `/app/onboarding` ne reprend pas la maquette telle quelle : il en garde le principe (réponses → conséquence visible → forfait) et le branche sur les données réelles.

- **Illustrations** : `apps/web/src/components/app/OnboardingArt.tsx`, quatre scènes SVG inline (dossier, cible, balayage, preuve). Elles héritent de l'encre et de l'accent du thème, ne pèsent rien et n'affichent aucun chiffre.
- **Métriques** : le rail « Le dossier » affiche le profil, les modules mesurables et les contrôles planifiés. Les valeurs sortent de `planAnalysis` et `capabilitiesForModule` (`@proofcore/core`) — le même registre que le moteur.
- **Tableau de bord** : l'écran 5 calcule, avant toute exécution, les modules applicables, le nombre de contrôles et les modules refusés avec leur raison, puis les dessine en barres par module (`CoverageBars`).
- **Forfait** : `GET /api/v1/plans` pour le catalogue et les limites réelles (`project_limit`, `monthly_test_runs`, `monthly_ai_audits`) ; `GET /api/v1/billing` pour la devise facturable et le nombre de projets ; la suggestion est déterministe (`recommendPlanKey`), pas un classement commercial.
- **Paiement** : `POST /api/v1/checkout/start`, redirection si le fournisseur renvoie une URL, sinon vérification via `GET /api/v1/checkout/{id}`. Un forfait déjà actif devient « Offre actuelle » et ne peut pas être racheté par erreur.

| Fonction                                                 | Code présent                                     | Test exécuté                                                           | Test réussi                                              | Parcours vérifié                                                | Production vérifiée                                      |
| -------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------- |
| Onboarding 6 écrans (version historique)                 | Remplacé par le protocole 7 étapes (§9)          | Oui, `node .qa-onboarding-app.mjs 1440` et `390`, 10/12/2026           | Oui, 0 erreur console, 0 px de débordement               | Oui, compte neuf → « Le forfait est actif »                     | Non — historique                                         |
| Métriques du registre + graphe par module                | Oui, `onboardingMetrics.ts`, `OnboardingArt.tsx` | Oui, `npx vitest run apps/web/src/pages/app/onboardingMetrics.test.ts` | Oui, 9 tests                                             | Oui, 3 modules / 4 contrôles affichés pour « parcours d'achat » | **ABSENT** en production (pas déployé)                   |
| Catalogue de forfaits réel                               | Oui                                              | Oui, même script                                                       | Oui, les forfaits et prix publics lus                            | Oui, mensuel/annuel                                             | **NON VÉRIFIÉ**                                          |
| Caisse + activation vérifiée (sandbox)                   | Oui                                              | Oui, même script                                                       | Oui, `checkout/start` 201, settle 200, statut `entitled` | Oui                                                             | **ABSENT** : aucun credentials SasPay, sandbox seulement |

Limites nommées : le diagnostic est une **planification**, pas un scan — aucun constat n'est produit ici. Le bouton « Analyser sans attendre » mène à `/app/start`, qui exécute le vrai scan. La version anglaise des nouveaux textes suit la même condition `fr ? … : …` que le reste de la page ; elle n'a pas été relue par un anglophone. Les forfaits déjà actifs sont refusés par le serveur (message réel affiché), non maquillés.

## 8. Instrumentation de l'onboarding — 10/12/2026

Sept événements, une liste fermée, stockés en first-party. Aucun script tiers, aucun cookie d'analytics, aucune adresse IP, aucun user-agent : `sessionId` est généré par le client pour une visite, et le serveur ne garde que l'espace et l'utilisateur que la session a déjà prouvés. Le site légal annonce « no third-party analytics » ; cette implémentation le respecte.

- **Table** : `onboarding_events` (migration `0029`), append-only, colonnes bornées. Aucun champ libre : un événement inconnu, une étape inconnue ou une clé en trop sont refusés en `400` (`onboardingEventSchema`).
- **Client** : `track()` en fire-and-forget depuis `Onboarding.tsx` — un échec de télémétrie ne coûte jamais une réponse enregistrée. `screen_viewed` est dédupliqué par visite.
- **Événements** : `screen_viewed`, `screen_completed`, `plan_recommended`, `plan_selected`, `plan_dismissed`, `checkout_started`, `payment_verified`.
- **Définitions** : complétion = `screen_completed` émis **après** l'enregistrement de la réponse ; abandon (`dropOff`) = sessions ayant vu l'écran sans complétion, pas une estimation ; acceptation = `plan_selected` dont `planKey` égale `recommendedKey`, sur les sessions ayant vu une recommandation.
- **Lecture** : `GET /api/v1/onboarding/metrics?workspaceId=…` — propriétaire et admins, fenêtre fixe de 30 jours, agrégation par session (`buildOnboardingFunnel`).

| Fonction                       | Code présent                                               | Test exécuté                                                       | Test réussi                                                                 | Parcours vérifié                                                           | Production vérifiée     |
| ------------------------------ | ---------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------- |
| Événements par écran + abandon | Oui, `onboarding_events`, `POST /api/v1/onboarding/events` | Oui, `pnpm exec vitest run apps/api/test/onboarding.test.ts`, 13/12/2026 | Oui, 21 tests dont dérivation, quota gratuit, drop-off, isolation d'espaces, refus d'événement inconnu | Oui, Playwright 7 étapes sur desktop et mobile, 13/12/2026 | **NON VÉRIFIÉ** (déploiement en attente) |
| Acceptation du forfait         | Oui, `buildOnboardingFunnel`                               | Oui, même commande : 1 accepté sur 2 sélections ⇒ 50 %             | Oui                                                                         | Oui, `acceptance=100%` après paiement                                      | **NON VÉRIFIÉ**         |
| Paiement vérifié               | Oui, émis sur le verdict serveur                           | Oui, QA jusqu'à « Le forfait est actif »                           | Oui, `paid=1`                                                               | Oui (sandbox)                                                              | **NON VÉRIFIÉ**         |

Limites nommées : les événements sont **déclarés par le client** ; la vérité d'un abonnement reste la table des abonnements, pas `payment_verified`. L'endpoint d'écriture est authentifié mais **non limité en débit** par espace. Aucune page ne lit encore le funnel : il se consulte par l'API, en attendant un écran d'analyse.


## 9. Protocole 7 étapes intégré — 13/12/2026

Le protocole de la maquette est maintenant le parcours réel de `/app/onboarding`. Les sections 3, 4 et 7 décrivent l'ancienne version et restent comme historique.

- **Écrans** : `workspace` → `profile` (rôle, risque, délai) → `address` → `analysis` → `impact` → `simulation` → `plan`. Le client envoie `teamScale`, `role`, `risk`, `deadline` ; le serveur dérive `goal` et `level` (`goalForRisk`, `levelForRole`) et accepte encore `goal`/`level` explicites pour les anciens clients.
- **Scan réel** : l'écran `analysis` appelle `POST /api/v1/audits` pour une seule page. Aucun faux rapport, aucune donnée de démonstration. Le quota est vérifié côté client et côté serveur (`free_analysis_used`), et une analyse offerte n'est comptée que si un preview est réellement renvoyé.
- **Retour dans un dossier** : un dossier existant rouvre la première question non répondue (`workspace`, `profile`, `address`, puis `impact`) sans relancer de scan. Le nom de l'espace est synchronisé séparément pour qu'une renomination ne réinitialise pas l'étape.
- **Données persistées** : migration D1 `0031_onboarding_protocol.sql` ajoute `team_scale`, `role`, `risk`, `deadline` à `workspace_onboarding`. Appliquée en production le 13/12/2026 (D1 `proofcore`, `4dd9116b-df79-47f4-99ef-eb19aa019405`).
- **Compatibilité** : `ONBOARDING_REQUIRED_FIELDS` reste basé sur `projectType`, `goal`, `level`, `target`. Un dossier ancien reste `completed` ; un nouveau dossier peut donc être marqué complet avant d'avoir répondu au protocole, limite assumée et à corriger lors d'un prochain changement de contrat.

| Fonction | Code présent | Test exécuté | Test réussi | Parcours vérifié | Production vérifiée |
| --- | --- | --- | --- | --- | --- |
| Protocole 7 étapes, FR/EN | Oui, `Onboarding.tsx` + `onboarding-protocol.css` | Oui, `pnpm test:e2e tests/e2e/onboarding.spec.ts`, 13/12/2026 | Oui, 8/8 (desktop + mobile) | Oui, `/app/onboarding`, 13/12/2026 | **PARTIEL** : migration D1 appliquée, SPA/Worker pas encore redéployés |
| Dérivation risque → goal, rôle → level | Oui, API + core | Oui, `vitest` API (21 tests) et core (7 tests), 13/12/2026 | Oui | Oui, Playwright (`.ob-derived`) | **PARTIEL** : code non déployé |
| Quota 2 analyses offertes | Oui, client + serveur | Oui, `vitest` API (test `freeAnalyses`) | Oui, `used: 1, limit: 2` | Oui, écran `analysis` | **PARTIEL** : code non déployé |
| Scan réel dans l'onboarding | Oui, `runScan` → `/api/v1/audits` | Oui, suite unitaire + E2E avec cible locale | Oui | Oui, cible sans page et cible locale | **NON VÉRIFIÉ** : scan externe réel non rejoué en production |

Limites nommées : la version anglaise n'a pas été relue par un anglophone ; le quota de scans est limité en mémoire par isolate Worker (20 scans/heure/utilisateur), pas globalement ; les scans avec rendu navigateur retombent sur le HTML serveur si Browser Run refuse une session, sans que l'interface ne le distingue clairement.

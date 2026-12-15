# PROOFCORE : le dossier d'ouverture

État relevé le 15 décembre 2026. Ce dépôt est public : aucun secret, aucune adresse de serveur et aucun détail de sécurité exploitable ne figure ici. Quand une ligne dit « voir le registre privé », le détail se note dans un document que seuls les trois fondateurs peuvent ouvrir (tâche A1).

**Les quatre états**

- **VÉRIFIÉ** : contrôlé, avec une preuve.
- **PARTIEL** : une partie existe, le manque est nommé.
- **ABSENT** : rien n'existe, ou rien n'a été trouvé.
- **NON VÉRIFIÉ** : personne n'a pu le contrôler.

**Qui fait quoi** : « fondateur » = l'un de vous trois ; « développement » = le code, avec Claude ou un développeur ; « prestataire » = juriste, comptable, SasPay, hébergeur.

**Durées** : ce sont des estimations de temps humain pour des gestes simples. « — » veut dire que je n'ai pas de base sérieuse pour donner un chiffre.

**Quelques mots utiles**

| Mot              | Sens                                                                                     |
| ---------------- | ---------------------------------------------------------------------------------------- |
| Déployer         | Mettre une nouvelle version en ligne                                                     |
| Retour arrière   | Remettre la version précédente en ligne                                                  |
| Worker           | Le programme hébergé chez Cloudflare qui répond aux demandes du site (comptes, analyses) |
| D1               | La base de données de ce Worker : les comptes et les résultats                           |
| Secret           | Un mot de passe entre deux logiciels. Il ne va jamais dans un message ni dans le dépôt   |
| Webhook          | Un message automatique de SasPay vers PROOFCORE : « ce paiement est passé »              |
| DNS              | L'annuaire de votre domaine, réglé chez la société où vous avez acheté le nom            |
| SPF, DKIM, DMARC | Trois lignes du DNS qui prouvent que vos e-mails viennent bien de vous                   |
| CI               | Le robot GitHub qui relit et teste le code à chaque envoi                                |
| Bac à sable      | Un faux paiement, pour tester. Aucun argent ne circule                                   |

---

## 1. Où vous en êtes

1. Le site répond en HTTPS, le certificat est valable jusqu'au 11 mars 2027, les en-têtes de protection sont présents. **VÉRIFIÉ**
2. L'API et sa base répondent « ok » (`https://proofcore.online/health`). **VÉRIFIÉ**
3. L'analyse sans compte a des limites par visiteur, par site visé et au total. **VÉRIFIÉ** dans le code.
4. Les tests profonds exigent une preuve que le site vous appartient. **VÉRIFIÉ** dans le code.
5. Les paiements en ligne sont en bac à sable. Un vrai paiement SasPay n'a jamais été fait. **NON VÉRIFIÉ**
6. KICHUB n'a pas encore d'existence juridique. Les pages légales n'ont plus de blancs : elles nomment la marque et le contact, pas encore le responsable ni son adresse. **Bloquant pour vendre**
7. Aucune sauvegarde n'est conservée hors de son hébergeur d'origine. La sauvegarde quotidienne de D1 échoue. **Bloquant**
8. Personne n'est prévenu si le site tombe : la surveillance est arrêtée depuis le 14 décembre. **Bloquant**
9. Le robot de contrôle GitHub est rouge, et plusieurs promesses de la page Confidentialité ne sont pas encore tenues par le code. **Bloquant**
10. **Verdict : n'ouvrez pas au public aujourd'hui, et n'encaissez rien.** Le produit est avancé. Ce qui manque est autour de lui : identité, sauvegarde, alerte, e-mails. Une ouverture gratuite et limitée est réaliste dès que la partie 2 est terminée (voir partie 7).

---

## 2. Bloquant avant d'ouvrir

Ouvrir, même gratuitement, veut dire garder les données de personnes réelles. Ces lignes valent donc aussi sans vente.

### 2.1 Société et textes légaux

| N°  | Tâche                                  | Pourquoi                                                               | Qui                       | Comment faire                                                                                                                                                                                                             | Comment vérifier                                                     | Durée   | État et preuve                                                                                                          |
| --- | -------------------------------------- | ---------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------- |
| A1  | Créer le registre privé                | Le dépôt est public. Il faut un lieu sûr pour les détails sensibles    | Un fondateur              | Créez un coffre partagé dans un gestionnaire de mots de passe. Ajoutez les deux associés. Rangez-y : accès, contacts, incidents, points de sécurité                                                                       | Les trois fondateurs l'ouvrent depuis leur téléphone                 | 1 h     | NON VÉRIFIÉ                                                                                                             |
| A2  | Choisir qui répond du service          | Tant que la société n'existe pas, une personne s'engage en son nom     | Les trois fondateurs      | 1. Choisissez la personne. 2. Faites-lui lire la partie 7. 3. Écrivez la décision et signez-la tous les trois. Portée exacte : **à confirmer avec un juriste de votre pays**                                              | Le papier signé est dans le registre privé                           | —       | ABSENT : `responsiblePerson: null` dans `packages/contracts/src/operator.ts`                                            |
| A3  | Donner nom, adresse et pays            | Un visiteur doit savoir à qui il confie ses données                    | Un fondateur              | Donnez au développement : nom du responsable, adresse postale, pays, e-mail de contact. Ces données seront publiques : demandez au juriste si une adresse de domiciliation est possible                                   | Ouvrez `/legal/terms` et `/legal/privacy` : aucun « À COMPLÉTER »    | 15 min  | ABSENT : champs vides dans `operator.ts`, blancs dans `apps/web/src/pages/Legal.tsx`                                    |
| A4  | Faire relire les textes légaux         | Les règles changent selon votre pays et celui de vos clients           | Prestataire (juriste)     | Envoyez les liens `/legal/terms`, `/legal/privacy`, `/legal/cookies`, et les deux nouvelles pages `/legal/notice` (mentions) et `/legal/sales` (vente) une fois en ligne. Posez les questions de la liste sous ce tableau | Vous avez une réponse écrite à chaque question                       | —       | NON VÉRIFIÉ                                                                                                             |
| A5  | Tenir les durées annoncées             | La page promet 30 jours au plus pour la file d'e-mails et les journaux | Développement             | Ajouter l'effacement automatique de la file d'e-mails après 30 jours, ou corriger le texte. Contrôler la durée des journaux chez l'hébergeur                                                                              | Un test crée un message de 31 jours et constate sa disparition       | —       | ABSENT : `sweepExpired` (`apps/api/src/retention-sweep.ts`) ne touche pas à `email_outbox`                              |
| A6  | Effacer vraiment tout à la suppression | La page promet que les données actives disparaissent tout de suite     | Développement             | Effacer aussi les fichiers de projet importés, rangés dans une seconde base. Le compte créé avec Google ou GitHub doit pouvoir être supprimé sans mot de passe                                                            | Test : compte avec fichiers importés, suppression, plus aucune ligne | —       | PARTIEL : la suppression existe (`routes/account.ts:687`), `deleteWorkspace` ne vise que D1 (`store/app-store.ts:2213`) |
| A7  | Permettre de récupérer ses données     | La page annonce ce droit, avec une réponse sous 30 jours               | Développement + fondateur | Au départ, une procédure à la main suffit si elle est écrite (partie 6.5). Un bouton « Télécharger mes données » viendra ensuite                                                                                          | Faites l'exercice sur votre propre compte                            | 1 à 2 h | ABSENT : aucun export de compte trouvé dans `apps/api/src/routes`                                                       |
| A8  | Lier les conditions à l'inscription    | Sans ce lien, il est difficile de dire que la personne les a lues      | Développement             | Les deux liens viennent d'être ajoutés dans le code. Il reste à les mettre en ligne (D10)                                                                                                                                 | Les deux liens s'ouvrent depuis `/signup`                            | —       | PARTIEL : présents dans `apps/web/src/pages/Auth.tsx`, pas encore en ligne                                              |

**Questions à poser au juriste** (toutes : **à confirmer avec un juriste de votre pays**)

1. Pouvons-nous ouvrir un service gratuit avant l'immatriculation ? Au nom de qui ?
2. Pouvons-nous encaisser avant l'immatriculation ? Sinon, à partir de quel document ?
3. Faut-il déclarer le traitement de données personnelles à une autorité ? Avant l'ouverture ?
4. Quelles mentions sont obligatoires sur le site et sur les reçus ?
5. Quelles règles s'appliquent à un client situé dans un autre pays, notamment en Europe ?
6. Existe-t-il un délai pour annuler un achat en ligne ? Comment l'écrire ?
7. Analyser un site sans l'accord de son propriétaire est-il risqué ? Notre texte protège-t-il assez ?
8. Combien de temps garder les factures quand un client supprime son compte ?
9. Que doit contenir un accord entre nous trois : parts, départ, propriété du code et du nom ?

### 2.2 Comptes, e-mails et domaine

| N°  | Tâche                                | Pourquoi                                                           | Qui                       | Comment faire                                                                                                                                                                                                              | Comment vérifier                                                                                       | Durée  | État et preuve                                                                                   |
| --- | ------------------------------------ | ------------------------------------------------------------------ | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------ | ------------------------------------------------------------------------------------------------ |
| B1  | Brancher l'envoi d'e-mails           | Sans lui, un mot de passe oublié bloque le client pour toujours    | Fondateur + développement | 1. Créez la boîte `support@proofcore.online` chez SpaceMail si elle manque. 2. Notez ses réglages SMTP (l'adresse du serveur d'envoi). 3. Posez les valeurs `SMTP_*` avec `npx wrangler secret put NOM`, depuis `apps/api` | Demandez un mot de passe oublié avec une adresse Gmail, une Outlook et une Yahoo : trois e-mails reçus | 1 h    | NON VÉRIFIÉ en production. Le code sait envoyer (`apps/api/src/email.ts:74`)                     |
| B2  | Ajouter la ligne DMARC               | Elle dit aux messageries quoi faire d'un faux e-mail à votre nom   | Un fondateur              | Chez le gestionnaire du domaine, zone DNS, ajoutez : type `TXT`, nom `_dmarc`, valeur `v=DMARC1; p=none; rua=mailto:support@proofcore.online`. Après deux semaines sans problème, passez `p=none` à `p=quarantine`         | `dig +short TXT _dmarc.proofcore.online` affiche la ligne                                              | 15 min | ABSENT (commande `dig`, 15 décembre)                                                             |
| B3  | Contrôler SPF et DKIM                | Un e-mail mal signé finit dans les indésirables                    | Un fondateur              | Envoyez un e-mail de PROOFCORE vers Gmail. Ouvrez-le, menu « ⋮ », « Afficher l'original »                                                                                                                                  | SPF, DKIM et DMARC affichent « PASS »                                                                  | 10 min | PARTIEL : les deux lignes sont publiées (`dig`), la signature d'un vrai message est NON VÉRIFIÉE |
| B4  | Confirmer l'adresse à l'inscription  | Sans cela, on peut créer un compte avec l'adresse d'un autre       | Développement             | L'e-mail de confirmation est en cours de codage. Décider ce qu'un compte non confirmé peut faire                                                                                                                           | Créez un compte : l'e-mail arrive et son lien fonctionne                                               | —      | PARTIEL : la page et le lien existent, l'envoi automatique est en cours                          |
| B5  | Envoyer la réponse du support        | Le site annonce « une réponse arrive par e-mail »                  | Développement             | Faire partir un e-mail quand un fondateur répond depuis la console                                                                                                                                                         | Écrivez au support, répondez, l'e-mail arrive                                                          | —      | ABSENT : `routes/admin.ts:317` enregistre la réponse et n'envoie rien                            |
| B6  | Ouvrir la console d'administration   | C'est là que vous lisez les messages, les comptes et les paiements | Un fondateur              | Posez la liste des adresses autorisées : `npx wrangler secret put ADMIN_EMAILS`, depuis `apps/api`. Chaque fondateur a son propre compte                                                                                   | `/app/admin` s'ouvre pour vous et se refuse à un compte ordinaire                                      | 15 min | NON VÉRIFIÉ en production. Protection lue dans `routes/admin.ts:60`                              |
| B7  | Protéger les comptes de l'entreprise | Qui prend le domaine ou GitHub prend tout le service               | Les trois fondateurs      | Pour le domaine, Cloudflare, GitHub, l'hébergeur, SpaceMail, SasPay et npm : double authentification, codes de secours dans le registre privé, deux fondateurs avec accès, renouvellement automatique du domaine           | Une liste cochée, service par service                                                                  | 2 h    | NON VÉRIFIÉ                                                                                      |

### 2.3 Sécurité et analyses abusives

| N°  | Tâche                                 | Pourquoi                                                                               | Qui                       | Comment faire                                                                                                                                                             | Comment vérifier                                             | Durée  | État et preuve                                                                                                                                    |
| --- | ------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | Renouveler les accès du serveur       | Un accès partagé dans une conversation n'est plus secret                               | Fondateur + développement | Voir le registre privé, point « accès serveur »                                                                                                                           | Voir le registre privé                                       | 1 h    | ABSENT : à faire en premier                                                                                                                       |
| C2  | Relire ce que le dépôt public raconte | Un document d'exploitation n'a pas à être public                                       | Développement             | Voir le registre privé, point « dépôt public ». Autre choix : rendre le dépôt privé, après contrôle des téléchargements qui en dépendent                                  | Voir le registre privé                                       | —      | PARTIEL : la détection de secrets de GitHub est active (`gh api`)                                                                                 |
| C3  | Corriger la carte de visite du robot  | Le robot donne au site visité une adresse d'explication. Elle mène à une autre société | Développement             | Remplacer l'adresse par une page de `proofcore.online`. Créer cette page : qui nous sommes, ce que fait le robot, comment le bloquer, où se plaindre                      | Le texte du robot cite `proofcore.online` et le lien s'ouvre | —      | ABSENT : `packages/core/src/crawl.ts:124` et `session.ts:337` citent un domaine tiers                                                             |
| C4  | Ouvrir une voie de signalement        | Un propriétaire mécontent doit vous joindre avant de joindre votre hébergeur           | Fondateur + développement | 1. Créez `abuse@` et `security@proofcore.online`, redirigées vers le support. 2. Publiez `/.well-known/security.txt` et un fichier `SECURITY.md`. 3. Suivez la partie 6.6 | Les deux adresses reçoivent un message, le fichier s'ouvre   | 30 min | ABSENT : `/.well-known/security.txt` répond 404                                                                                                   |
| C5  | Pouvoir bloquer un site ou un compte  | Quand un propriétaire dit « arrêtez », il faut pouvoir obéir dans l'heure              | Développement             | Ajouter une liste de sites jamais analysés et une suspension de compte, avec une trace                                                                                    | Un site ajouté à la liste est refusé, avec ou sans compte    | —      | ABSENT : aucune liste de refus trouvée, la console ne permet que lire et répondre (`routes/admin.ts`)                                             |
| C6  | Faire confirmer le droit d'analyser   | La règle est dans les conditions, l'écran ne la rappelle pas                           | Développement             | Ajouter près du bouton : « J'ai le droit d'analyser ce site »                                                                                                             | La phrase est visible sur l'accueil et sur la page d'analyse | —      | PARTIEL : règle dans `Legal.tsx`, rien trouvé dans `Home.tsx` ni `Scan.tsx`                                                                       |
| C7  | Garder les limites de l'analyse       | Elles empêchent d'utiliser PROOFCORE contre quelqu'un                                  | Développement             | Rien à changer. Surveillez les refus la première semaine. Contrôler que chaque visiteur est compté séparément                                                             | Deux connexions différentes ont chacune leur quota           | 10 min | VÉRIFIÉ dans le code : 8 par visiteur, 30 par site, 600 au total, par heure (`routes/public-scan.ts`). Comptage par visiteur en ligne NON VÉRIFIÉ |
| C8  | Couper le paiement de démonstration   | Un service ouvert ne doit pas tourner avec un faux paiement. Détail : registre privé   | Développement             | Même geste que F4. Il vaut aussi pour une ouverture gratuite                                                                                                              | La page de paiement refuse, ou n'existe plus                 | —      | ABSENT : `/health` affiche encore `sandbox` (15 décembre)                                                                                         |

### 2.4 Sauvegardes, surveillance et mise en ligne

| N°  | Tâche                                              | Pourquoi                                                                     | Qui                       | Comment faire                                                                                                                                                                                                                                 | Comment vérifier                                                            | Durée  | État et preuve                                                                                                                                  |
| --- | -------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Mettre la sauvegarde de la base dans un lieu privé | Sans copie, une erreur efface tous les comptes                               | Développement             | **Ne posez pas encore les deux clés GitHub demandées.** D'abord, changer la destination pour un stockage privé, et chiffrer la copie. Raison : voir le registre privé, point « sauvegardes »                                                  | La copie est illisible sans la clé, et inaccessible sans votre compte       | —      | ABSENT : destination à corriger dans `.github/workflows/db-backup.yml`                                                                          |
| D2  | Faire passer la sauvegarde quotidienne             | Elle échoue chaque jour                                                      | Fondateur + développement | Après D1 seulement : posez `CLOUDFLARE_API_TOKEN` (droits limités à la base) et `CLOUDFLARE_ACCOUNT_ID` dans GitHub, Settings, Secrets and variables, Actions. Lancez « D1 backup » à la main                                                 | Le passage est vert trois jours de suite                                    | 30 min | ABSENT : aucun succès trouvé (`gh run list --workflow db-backup.yml --status success`)                                                          |
| D3  | Restaurer pour de vrai, ailleurs                   | Une sauvegarde jamais restaurée est un espoir, pas une sauvegarde            | Développement             | 1. Prenez la copie de la veille. 2. Restaurez-la dans une base neuve, jamais en production. 3. Comparez le nombre de comptes. 4. Notez le temps. Guide : `docs/PROOFCORE_BACKUP_RESTORE.md`                                                   | Un compte rendu daté : nombre de lignes égal, durée notée                   | —      | PARTIEL : exercice local réussi le 26 novembre, jamais fait avec la vraie base (même guide, partie 5)                                           |
| D4  | Copier les sauvegardes du serveur ailleurs         | Elles sont sur le serveur qu'elles protègent                                 | Développement             | Envoyer chaque nuit une copie chiffrée vers un autre hébergeur. Garder au moins 30 jours                                                                                                                                                      | La copie d'hier existe hors du serveur                                      | —      | PARTIEL : copie quotidienne gardée 7 jours sur le même serveur                                                                                  |
| D5  | Être prévenu d'une panne                           | Aujourd'hui, vos clients le sauront avant vous                               | Un fondateur              | Ouvrez un compte chez un service de surveillance externe. Surveillez `https://proofcore.online/`, `https://proofcore.online/health` (mot attendu : `"database":"ok"`) et l'expiration du certificat. Alerte par e-mail et sur deux téléphones | Déclenchez une alerte de test : deux téléphones sonnent                     | 30 min | ABSENT : la surveillance prévue passait par n8n, arrêté depuis le 14 décembre                                                                   |
| D6  | Voir les erreurs                                   | Une erreur silencieuse peut durer des semaines                               | Développement             | Les erreurs sont écrites dans les journaux Cloudflare. Ajouter une alerte quand elles se multiplient. Attention : un outil externe oblige à modifier la page Confidentialité                                                                  | Une erreur provoquée en test arrive dans la boîte du développement          | —      | PARTIEL : journaux activés (`apps/api/wrangler.toml`, `observability`), aucune alerte                                                           |
| D7  | Remettre le robot GitHub au vert                   | Rouge en permanence, il ne protège plus de rien                              | Développement             | Envoyer la correction de mise en forme déjà faite, puis lire le reste : lint, tests, compilation, navigateur                                                                                                                                  | `gh run list --branch master` affiche « success »                           | —      | ABSENT : dernier succès le 12 décembre, échecs depuis                                                                                           |
| D8  | Protéger la branche principale                     | Une erreur envoyée un soir peut partir en ligne                              | Un fondateur              | GitHub, Settings, Branches : exiger une demande de fusion et le contrôle vert sur `master`. Dans Code security : activez Dependabot et le signalement privé de failles                                                                        | Un envoi direct sur `master` est refusé                                     | 20 min | ABSENT : « Branch not protected » ; Dependabot et signalement privé désactivés (`gh api`)                                                       |
| D9  | Écrire et répéter la mise en ligne                 | Le site et l'API se déploient séparément. L'un sans l'autre casse le service | Développement             | Ordre : sauvegarde, base de données, API, site, contrôle. Répéter aussi le retour arrière (partie 5.4)                                                                                                                                        | Une mise en ligne et un retour arrière faits avant le jour J, durées notées | —      | PARTIEL : procédure écrite, image précédente gardée (`.github/workflows/ci.yml:121`), retour arrière NON VÉRIFIÉ, déploiement automatique coupé |
| D10 | Mettre en ligne la version préparée                | La production ne contient pas la connexion Google et GitHub, par exemple     | Développement             | Après D2, D7 et D9. Lire la liste des changements avant                                                                                                                                                                                       | `/api/auth/providers` répond autre chose que 404                            | —      | ABSENT : l'adresse répond 404 en ligne alors que le code existe (`routes/oauth.ts:136`)                                                         |

---

## 3. Avant d'encaisser

À faire en plus de la partie 2. Rien ici n'est utile si vous ouvrez sans vendre.

### 3.1 Société, argent et comptabilité

| N°  | Tâche                           | Pourquoi                                                                   | Qui                       | Comment faire                                                                                                                                           | Comment vérifier                                                      | Durée    | État et preuve                                                                                |
| --- | ------------------------------- | -------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------- |
| E1  | Finir l'immatriculation         | Elle donne un numéro, un compte bancaire et une existence face au client   | Fondateur + prestataire   | Suivez le dossier en cours et `docs/launch/KICHUB-JURIDIQUE.md`. Demandez une date écrite. Listez les pièces manquantes                                 | Vous avez le document officiel                                        | —        | PARTIEL : en cours                                                                            |
| E2  | Signer l'accord entre associés  | Les désaccords coûtent plus cher après les premiers revenus                | Les trois + juriste       | Écrire : parts, rôles, décisions, départ, propriété du code, du nom et du domaine. **À confirmer avec un juriste de votre pays**                        | Document signé par les trois                                          | —        | NON VÉRIFIÉ                                                                                   |
| E3  | Protéger le nom                 | Le nom « ProofStack » est déjà utilisé par une autre société               | Fondateur + prestataire   | Recherchez PROOFCORE dans le registre des marques de votre pays et dans ceux des pays visés. Finissez de retirer l'ancien nom                           | Recherche datée dans le registre privé                                | 2 h      | NON VÉRIFIÉ. Ancien nom encore présent dans l'adresse du dépôt et de sites de secours         |
| E4  | Ouvrir un compte bancaire dédié | Mélanger argent personnel et argent du service rend les comptes illisibles | Un fondateur              | Ouvrez-le au nom de la société. Demandez à SasPay comment et quand l'argent y arrive                                                                    | Un premier versement de test est arrivé                               | —        | NON VÉRIFIÉ                                                                                   |
| E5  | Régler impôts et taxes          | Vendre à l'étranger peut créer des obligations dans plusieurs pays         | Prestataire (comptable)   | Demandez : taxe sur les ventes, régime, mentions du reçu, ventes en dollars, durée de conservation. **À confirmer avec un professionnel de votre pays** | Réponses écrites                                                      | —        | NON VÉRIFIÉ                                                                                   |
| E6  | Garder les factures             | Supprimer un espace efface aujourd'hui ses factures et ses paiements       | Développement + comptable | Décider quoi garder et combien de temps, puis séparer la facture du reste des données. Le dire dans la page Confidentialité                             | Test : après suppression du compte, la facture reste, sans le contenu | —        | ABSENT : `invoices` et `payment_intents` effacés (`store/app-store.ts:2213`)                  |
| E7  | Tenir un livre de comptes       | Vous devez savoir chaque mois si vous gagnez ou perdez                     | Un fondateur              | Un tableau : date, client, montant, commission, net reçu, dépense, justificatif. Dépenses : serveur, domaine, e-mails, IA, juriste                      | Le total du mois correspond à la banque et à SasPay                   | 1 h/mois | NON VÉRIFIÉ                                                                                   |
| E8  | Valider les prix                | Les petits prix peuvent être mangés par les commissions                    | Les trois fondateurs      | Demandez la commission carte exacte à SasPay. Calculez le net pour 5, 9, 29 et 99 dollars                                                               | Décision datée                                                        | 1 h      | VÉRIFIÉ en ligne : 5, 9, 29 et 99 dollars par mois (`/api/v1/plans`). Commission NON VÉRIFIÉE |

### 3.2 Paiement par carte avec SasPay

La carte passe en dollars uniquement, sur une page de SasPay. PROOFCORE ne voit jamais le numéro. Il n'y a pas de prélèvement automatique : chaque période est un nouveau paiement.

| N°  | Tâche                                  | Pourquoi                                                                 | Qui                       | Comment faire                                                                                                                                                                                      | Comment vérifier                                                            | Durée       | État et preuve                                                                                                                             |
| --- | -------------------------------------- | ------------------------------------------------------------------------ | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| F1  | Faire activer la carte                 | Le réseau « card » peut exister sans être ouvert sur votre compte        | Fondateur + SasPay        | Écrivez à SasPay : la carte est-elle active pour nous ? Quels documents manquent ? Quelle commission ? Quel délai de versement ? Comment rembourser ? Que se passe-t-il quand un client conteste ? | Réponse écrite dans le registre privé                                       | 20 min      | NON VÉRIFIÉ                                                                                                                                |
| F2  | Remplir l'identité du vendeur          | Un verrou refuse tout paiement réel sans nom, adresse et pays            | Fondateur + développement | Même fiche que A3. Après l'immatriculation, ajouter forme, nom officiel et numéro                                                                                                                  | Le paiement réel n'est plus refusé pour ce motif                            | 15 min      | PARTIEL : fiche écrite (`packages/contracts/src/operator.ts`), verrou écrit et testé selon `docs/launch/KICHUB-JURIDIQUE.md`, pas en ligne |
| F3  | Passer le parcours avec la clé de test | On découvre les erreurs sans perdre d'argent                             | Développement             | Clé `sk_test_` et secret du webhook : étapes dans `NEEDS_FROM_LAUDES.md`. Jouez : réussi, refusé, abandonné, fermé trop tôt, payé deux fois                                                        | Cinq cas, cinq résultats attendus, avec captures et date                    | —           | NON VÉRIFIÉ chez SasPay                                                                                                                    |
| F4  | Couper le bac à sable en production    | Un faux paiement ne doit donner aucun droit dans un service ouvert       | Développement             | Retirer `ALLOW_SANDBOX_BILLING` de la production. **À faire avant toute ouverture, même gratuite**                                                                                                 | `/health` n'affiche plus `sandbox`, ou la page de paiement refuse           | —           | ABSENT : le réglage est actif (`/health`, 15 décembre)                                                                                     |
| F5  | Faire un vrai petit achat              | C'est la seule preuve que tout marche                                    | Un fondateur              | Achetez l'offre à 5 dollars avec votre carte. Attendez le versement. Demandez ensuite un remboursement                                                                                             | Formule active, reçu reçu, argent en banque, remboursement reçu             | —           | NON VÉRIFIÉ                                                                                                                                |
| F6  | Contrôler les e-mails de paiement      | Sans prélèvement automatique, le rappel est votre renouvellement         | Développement             | Reçu, refus, rappel avant la fin, fin de période. En cours de codage                                                                                                                               | Les quatre e-mails reçus, montant et date exacts, en français et en anglais | —           | PARTIEL : en cours                                                                                                                         |
| F7  | Faire relire les conditions de vente   | Prix, durée, annulation et remboursement doivent être lus avant de payer | Juriste + développement   | Écrire en clair : « pas de renouvellement automatique », devise, délai de réponse, cas de remboursement. Case à cocher avant de payer. **À confirmer avec un juriste de votre pays**               | La case est obligatoire et la version acceptée est enregistrée              | —           | PARTIEL : page et case écrites, relecture non faite, pas en ligne                                                                          |
| F8  | Écrire la règle de remboursement       | Une réponse rapide évite la plupart des contestations                    | Les trois fondateurs      | Proposition : remboursement sans discussion si la demande arrive vite et si le service n'a pas servi. Fixez vous-mêmes le nombre de jours, dans le respect de la loi                               | La règle est dans les conditions de vente et dans la fiche support          | 30 min      | PARTIEL : double paiement et offre non ouverte sont prévus (`Legal.tsx`), aucun délai annoncé                                              |
| F9  | Rapprocher les paiements               | Un client peut payer sans recevoir sa formule                            | Fondateur + développement | Chaque jour au début : comparez la console PROOFCORE et le tableau SasPay. Un contrôle automatique toutes les 15 minutes est en cours de codage                                                    | Zéro écart, ou chaque écart expliqué                                        | 10 min/jour | PARTIEL : `sweepOpenPayments` (`retention-sweep.ts`) écrit, pas en ligne                                                                   |

---

## 4. Après l'ouverture

### 4.1 La première semaine

| N°  | Tâche                                  | Pourquoi                                                               | Qui                       | Comment faire                                                                                                                                                                                | Comment vérifier                                           | Durée       | État et preuve                                                                                                 |
| --- | -------------------------------------- | ---------------------------------------------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------- |
| G1  | Lire le support deux fois par jour     | Les premiers clients vous disent ce qui casse                          | Rôle « clients »          | `/app/admin`, matin et fin d'après-midi. Réponse le jour même. Modèles en partie 6                                                                                                           | Aucun message sans réponse après 24 h                      | 30 min/jour | PARTIEL : formulaire, référence et console présents (`routes/account.ts:404`, `routes/admin.ts:300`), voir B5  |
| G2  | Activer Google et GitHub               | Moins de mots de passe oubliés                                         | Un fondateur              | Étapes dans `NEEDS_FROM_LAUDES.md`. Attendez que la page Confidentialité soit complète : Google la demande                                                                                   | Un compte créé avec chaque bouton                          | 1 h         | PARTIEL : codé, caché sans clés, parcours réel NON VÉRIFIÉ                                                     |
| G3  | Contrôler votre offre Cloudflare       | L'offre gratuite s'arrête à 100 000 demandes par jour, puis refuse     | Un fondateur              | Tableau de bord Cloudflare, Workers, « Usage ». Au-delà de la moitié du plafond, passez à l'offre payante : 5 dollars par mois selon `Docs/analysis/CAPACITY_OPTIONS.md`. Revérifiez ce prix | Une alerte d'usage est réglée                              | 20 min      | NON VÉRIFIÉ : offre actuelle inconnue                                                                          |
| G4  | Plafonner la dépense d'IA              | Une IA incluse coûte à chaque question                                 | Un fondateur              | Avant de poser une clé d'IA, réglez un plafond mensuel chez le fournisseur. Développement : fixer un quota par offre                                                                         | Le plafond est visible chez le fournisseur                 | 20 min      | ABSENT : pas de clé incluse ; la limite actuelle est très haute, `AI_RATE_LIMIT_PER_HOUR` dans `wrangler.toml` |
| G5  | Corriger les fausses pages             | Une adresse inexistante répond « tout va bien ». Google peut l'indexer | Développement             | Répondre 404 avec la page « introuvable » pour toute adresse inconnue                                                                                                                        | `curl -I https://proofcore.online/nexiste-pas` affiche 404 | —           | ABSENT : répond 200 avec le contenu de l'accueil                                                               |
| G6  | Nettoyer le texte lu sans JavaScript   | Les moteurs lisent « Proof%20Core » et une liste de mots-clés          | Développement             | Utiliser `escapeHtml` au lieu de `escape`. Remplacer la liste par un vrai texte                                                                                                              | `curl -s https://proofcore.online/` ne contient plus `%20` | —           | ABSENT : `apps/web/scripts/prerender.js:86`                                                                    |
| G7  | Rendre le français trouvable           | Les pages envoyées aux moteurs sont en anglais seulement               | Développement             | Donner au français ses propres adresses (`/fr/…`), avec leur texte, et les déclarer                                                                                                          | `/fr` contient du français sans JavaScript                 | —           | ABSENT : `lang="en"` partout, les deux langues déclarent la même adresse                                       |
| G8  | Déclarer le site à Google              | Vous verrez les recherches et les erreurs                              | Un fondateur              | Google Search Console, propriété `proofcore.online`, Sitemaps : `https://proofcore.online/sitemap.xml`                                                                                       | Le sitemap est « Réussite »                                | 15 min      | PARTIEL : sitemap (17 pages) et validation DNS présents, envoi NON VÉRIFIÉ                                     |
| G9  | Mesurer sans pister                    | Vous devez savoir si les gens réussissent leur première analyse        | Rôle « produit »          | Utilisez les chiffres que vous avez déjà : inscriptions, première analyse, retours, paiements (`/app/admin`). N'ajoutez aucun traceur : la page Confidentialité le promet                    | Un relevé par semaine, quatre chiffres                     | 20 min/sem. | VÉRIFIÉ : aucun traceur trouvé dans `apps/web` ; compteurs dans `routes/admin.ts:76`                           |
| G10 | Publier npm à jour                     | Qui installe la commande reçoit une ancienne version                   | Un fondateur              | `npm login`, puis la publication, ou le secret `NPM_TOKEN` dans GitHub et relancer « release »                                                                                               | `npm view proofcore version` affiche la version du site    | 30 min      | PARTIEL : npm 0.6.0, GitHub 0.6.3                                                                              |
| G11 | Faire le tour au clavier et au lecteur | Une personne aveugle ou sans souris doit pouvoir s'inscrire et payer   | Fondateur + développement | Sans souris : accueil, inscription, analyse, paiement. Puis avec le lecteur d'écran du téléphone                                                                                             | Aucun blocage, notes datées                                | 1 h         | PARTIEL : contrôle automatique présent (`tests/e2e/a11y.spec.ts`), non rejoué ici                              |
| G12 | Faire relire par cinq inconnus         | Vous connaissez trop le produit pour voir ses pièges                   | Rôle « produit »          | Cinq personnes, une consigne : « trouvez un problème sur votre site ». Regardez sans aider                                                                                                   | Liste des dix premiers blocages                            | 5 h         | NON VÉRIFIÉ                                                                                                    |

### 4.2 Plus tard

| N°  | Tâche                                    | Pourquoi                                                                        | Qui                       | Comment faire                                                                                                                             | Comment vérifier                                         | Durée  | État et preuve                                                                                                    |
| --- | ---------------------------------------- | ------------------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------- |
| H1  | Placer un réseau de cache devant le site | Les pages répondent en environ une seconde depuis mon poste                     | Fondateur + développement | Suivre le levier 1 de `Docs/analysis/FREE_CAPACITY_LEVERS.md`. Copier d'abord toutes les lignes e-mail du DNS, sinon le courrier s'arrête | Le site et les e-mails marchent, temps de réponse réduit | —      | ABSENT : réponses directes du serveur, sans en-tête de cache Cloudflare                                           |
| H2  | Mesurer la vraie capacité                | 500 000 personnes en même temps : non prouvé, hors de portée de ce serveur seul | Développement             | Test de charge depuis l'extérieur, sur une copie, avec l'accord de l'hébergeur. N'annoncez aucun chiffre avant                            | Rapport daté : débit, erreurs, point de rupture          | —      | NON VÉRIFIÉ : mesures faites depuis le serveur lui-même                                                           |
| H3  | Signer l'application de bureau           | Windows et macOS affichent un avertissement qui fait fuir                       | Fondateur + développement | Acheter un certificat Windows et un compte développeur Apple, au nom de la société. Donc après E1                                         | Installation sans avertissement                          | —      | ABSENT : site honnête, « non signée » (`Download.tsx:270`). `ZERO_COST_OPERATIONS.md` dit « signés » : à corriger |
| H4  | Viser les boutiques d'applications       | Utile seulement si des clients le demandent                                     | Les trois fondateurs      | Ne rien faire maintenant. Reparlez-en après H3                                                                                            | Décision datée                                           | —      | ABSENT, volontairement                                                                                            |
| H5  | Ajouter une double authentification      | Les rapports décrivent les faiblesses d'un site                                 | Développement             | Code temporaire, avec codes de secours                                                                                                    | Connexion refusée sans le code                           | —      | ABSENT : rien trouvé dans l'API ni le site                                                                        |
| H6  | Publier une page d'état                  | Elle évite cinquante messages « c'est en panne ? »                              | Développement             | Utiliser la page publique du service choisi en D5, hébergée ailleurs                                                                      | Elle reste ouverte quand le site est coupé               | —      | ABSENT : `/status` renvoie l'accueil                                                                              |
| H7  | Fermer les anciennes adresses            | Deux copies du site tournent encore sous l'ancien nom                           | Développement             | Les rediriger vers `proofcore.online`, puis retirer leurs autorisations                                                                   | Les anciennes adresses redirigent                        | —      | PARTIEL : elles répondent 200, mais indiquent la bonne adresse aux moteurs                                        |
| H8  | Utiliser ou garder `proofcore.dev`       | Un domaine sans règle e-mail peut servir à vous imiter                          | Un fondateur              | Le rediriger vers le site. Ajouter un SPF « aucun envoi » : `v=spf1 -all`                                                                 | `dig +short TXT proofcore.dev`                           | 15 min | ABSENT : aucun MX ni SPF (`dig`)                                                                                  |
| H9  | Faire tester la sécurité                 | Vous vendez des contrôles de sécurité : on vous testera                         | Prestataire               | Audit externe limité : comptes, paiements, analyses                                                                                       | Rapport et corrections                                   | —      | NON VÉRIFIÉ par un tiers. `pnpm audit --prod` : aucune faille connue (15 décembre)                                |
| H10 | Assurer l'activité                       | Un client peut vous reprocher un résultat faux                                  | Fondateur + prestataire   | Demander un devis de responsabilité professionnelle. **À confirmer avec un professionnel de votre pays**                                  | Décision datée                                           | —      | NON VÉRIFIÉ                                                                                                       |

### 4.3 Communication

1. **Avant** : préparez une phrase, trois captures, une vidéo courte et une liste de 30 personnes à prévenir une par une.
2. **La phrase** : dites ce que fait l'outil. « PROOFCORE ouvre votre site, l'essaie et vous montre ce qui ne va pas, avec la preuve. »
3. **À ne jamais écrire** : « sécurité garantie », « 500 000 utilisateurs », « certifié », un faux avis, ou un logo de client sans son accord écrit.
4. **L'ordre** : vos contacts, puis les groupes où vous êtes déjà connus, puis les réseaux, puis les annuaires de produits.
5. **Pas de publicité payante** avant d'avoir vu des inconnus réussir seuls.
6. **Ne publiez jamais** les défauts d'un site qui n'est pas à vous.

---

## 5. Le jour J

Choisissez un mardi ou un mercredi. Jamais un vendredi, une veille de fête, ni un jour où l'un de vous est absent. Les heures sont celles de votre pays.

### 5.1 La veille

1. Plus aucun changement de code après midi.
2. Relisez les critères de la partie 5.3. Un seul « non » reporte l'ouverture.
3. Chacun dort avec son téléphone chargé et sait qui appelle qui.

### 5.2 Heure par heure

| Heure         | Action                                                                                                | Qui               |
| ------------- | ----------------------------------------------------------------------------------------------------- | ----------------- |
| 08 h 00       | Sauvegarde fraîche, hors du serveur. Notez la version en ligne                                        | Technique         |
| 08 h 30       | Mise en ligne dans l'ordre : base, API, site                                                          | Technique         |
| 09 h 00       | Parcours complet avec une adresse neuve : inscription, e-mail, analyse, rapport, support, suppression | Clients           |
| 09 h 30       | Si vous vendez : un achat réel, son reçu, son affichage chez SasPay                                   | Argent            |
| 10 h 00       | **Décision à trois : oui ou non**                                                                     | Les trois         |
| 10 h 15       | Message aux 10 premières personnes seulement                                                          | Clients           |
| 11 h 00       | Contrôle : erreurs, e-mails partis, analyses finies                                                   | Technique         |
| 12 h 00       | Si tout va bien : message aux 20 suivantes                                                            | Clients           |
| 14 h 00       | Contrôle, puis publication sur vos réseaux                                                            | Clients           |
| 16 h 00       | Réponse à chaque message. Liste des trois problèmes les plus fréquents                                | Les trois         |
| 18 h 00       | Bilan de 15 minutes : inscrits, analyses, erreurs, paiements. Aucun changement le soir, sauf panne    | Les trois         |
| 21 h 00       | Dernier regard sur la surveillance et les paiements                                                   | Personne de garde |
| Lendemain 8 h | Sauvegarde passée ? Messages de la nuit ? Paiements rapprochés ?                                      | Les trois         |

### 5.3 Ouvrir, oui ou non

**Oui seulement si tout est vrai :**

- [ ] Nom, adresse et pays sont sur les pages légales, sans blanc.
- [ ] Le juriste a répondu sur l'ouverture avant immatriculation.
- [ ] Les accès du serveur sont renouvelés (C1).
- [ ] Trois sauvegardes de suite ont réussi, dans un lieu privé, et une a été restaurée.
- [ ] L'alerte de panne a sonné sur deux téléphones.
- [ ] Le mot de passe oublié arrive sur Gmail, Outlook et Yahoo.
- [ ] Le robot GitHub est vert sur la version mise en ligne.
- [ ] Le bac à sable est coupé en production (F4).
- [ ] Vous pouvez bloquer un site ou un compte (C5).
- [ ] Le retour arrière a été répété.
- [ ] Si vous vendez : un achat réel et un remboursement réel ont réussi.

### 5.4 Revenir en arrière

**Revenez en arrière sans débat** si : personne ne peut se connecter depuis 10 minutes ; un client voit les données d'un autre ; un paiement est pris sans donner la formule, deux fois ; des données disparaissent.

1. Dites dans votre groupe : « retour arrière, je le fais ».
2. Coupez d'abord la vente si l'argent est touché.
3. **API** : depuis `apps/api`, `npx wrangler deployments list`, puis `npx wrangler rollback`.
4. **Site** : la version précédente est gardée sur le serveur. Commandes dans le registre privé.
5. **Base** : ne la restaurez jamais dans la précipitation, vous perdriez les inscriptions depuis la copie. À décider à deux.
6. Refaites le parcours de 09 h 00.
7. Prévenez les personnes touchées. Écrivez ce qui s'est passé.

Si un client a vu les données d'un autre, fermez le service d'abord, puis suivez la partie 6.3.

---

## 6. Comment vous organiser à trois

### 6.1 Les rôles

| Rôle          | S'occupe de                                                            | Remplacé par |
| ------------- | ---------------------------------------------------------------------- | ------------ |
| **Technique** | Mises en ligne, sauvegardes, alertes, sécurité, développement          | Argent       |
| **Clients**   | Support, textes, communication, signalements, essais avec des inconnus | Technique    |
| **Argent**    | Société, juriste, comptable, SasPay, remboursements, dépenses          | Clients      |

Règles simples : un seul responsable par tâche. Deux personnes ont chaque accès important. Une dépense, un prix ou un texte légal se décide à trois. Une urgence technique se décide seul, puis s'explique.

**De garde** : une personne par semaine, à tour de rôle. Elle garde son téléphone et répond aux alertes.

### 6.2 La semaine

| Quand               | Quoi                                                                                                                 | Durée  |
| ------------------- | -------------------------------------------------------------------------------------------------------------------- | ------ |
| Chaque matin        | Alertes, support, paiements en attente, sauvegarde de la nuit                                                        | 15 min |
| Lundi               | Trois priorités pour la semaine, pas plus. Un nom par priorité                                                       | 30 min |
| Mardi à jeudi       | Mises en ligne, le matin                                                                                             | —      |
| Vendredi            | Quatre chiffres : inscrits, premières analyses réussies, retours, paiements. Puis : ce qui a cassé, ce qu'on apprend | 30 min |
| Une fois par mois   | Comptes, dépenses, liste des accès, mises à jour du serveur                                                          | 2 h    |
| Tous les trois mois | Restauration d'une sauvegarde, relecture des textes légaux                                                           | —      |

**Où écrire** : les décisions dans un seul document partagé et privé (date, décision, raison, qui). Les tâches dans un seul tableau. Les problèmes du produit dans les « issues » GitHub, sans donnée de client ni faille : elles sont publiques. Une décision prise dans une discussion n'existe pas tant qu'elle n'est pas recopiée.

### 6.3 Un incident

1. **Prévenez** les deux autres. Une seule personne dirige.
2. **Arrêtez les dégâts** : retour arrière, vente coupée ou service fermé.
3. **Gardez les traces** : heure, captures, journaux. N'effacez rien.
4. **Informez** les clients en une heure : « Le service a un problème depuis 10 h. Nous y travaillons. Prochaine nouvelle à midi. » Tenez l'heure promise.
5. **Réparez**, puis refaites le parcours complet.
6. **Écrivez** : ce qui s'est passé, pourquoi, ce qui change. Sans chercher un coupable.

Si des données personnelles ont pu être vues ou perdues : appelez le juriste le jour même. Beaucoup de pays imposent de prévenir une autorité, et parfois les personnes, dans un délai court. **À confirmer avec un juriste de votre pays, avant l'ouverture.**

### 6.4 Une plainte de paiement

1. Répondez le jour même : « Nous avons bien reçu votre message. Nous vérifions et nous revenons vers vous avant demain soir. »
2. Demandez la date, le montant et l'e-mail du compte. **Jamais** le numéro de carte, même en partie, ni une capture de la carte.
3. Comparez la console PROOFCORE et le tableau SasPay.
4. Payé sans formule : activez le droit par la voie prévue par le développement, puis excusez-vous. Débité deux fois : remboursez le second. Refusé : la banque décide, proposez de réessayer.
5. Un remboursement se fait à la main chez SasPay. Notez la référence et la date.
6. Un client qui conteste auprès de sa banque : répondez avec le reçu, la date d'usage et les conditions acceptées.

### 6.5 Une demande sur des données personnelles

1. Notez la date. Votre page promet une réponse sous 30 jours.
2. Vérifiez que la personne écrit depuis l'adresse du compte. Sinon, demandez-le.
3. **Voir ou récupérer** : le développement prépare un fichier avec le compte, les projets, les analyses et les messages. Jamais les données d'un autre membre.
4. **Corriger** : changez, puis confirmez.
5. **Effacer** : Réglages, « Supprimer le compte ». Les sauvegardes gardent encore une copie jusqu'à leur expiration : dites-le.
6. Répondez et notez la date de fin. En cas de doute : **à confirmer avec un juriste de votre pays**.

### 6.6 Un signalement d'abus

Exemple : « Votre robot visite mon site, arrêtez. »

1. Répondez dans la journée, sans vous défendre.
2. Demandez l'adresse du site, l'heure et, si possible, une ligne de son journal.
3. Bloquez ce site tout de suite (C5). Pas besoin de preuve pour arrêter.
4. Cherchez qui a lancé l'analyse. Un usage clairement hostile : suspendez le compte.
5. Confirmez au plaignant : « C'est arrêté depuis telle heure. »
6. Ne donnez jamais l'identité du client au plaignant. Une autorité la demande : appelez le juriste.

---

## 7. Ouvrir sans vendre

C'est l'option que je recommande. Vous apprenez avec de vrais utilisateurs pendant que l'immatriculation avance, sans prendre l'argent de personne.

**Ce qui change**

| Sujet           | En ouverture gratuite                                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Nom affiché     | « Bêta gratuite ». Les prix restent visibles avec « bientôt », sans bouton d'achat                                               |
| Paiement        | Entièrement coupé, bac à sable compris (F4)                                                                                      |
| Qui répond      | Une personne physique, nommée sur le site, tant que la société n'existe pas (A2)                                                 |
| Textes légaux   | Conditions, confidentialité et cookies restent obligatoires à compléter. Les conditions de vente attendent                       |
| Nombre          | Proposition : 50 personnes invitées, puis 200 si deux semaines passent sans incident                                             |
| Limites d'usage | Aujourd'hui, deux analyses gratuites par compte (`apps/api/src/free-preview.ts`). À vous de décider si c'est assez pour une bêta |
| Promesse        | « Le service peut s'arrêter ou changer. Vous pouvez supprimer votre compte quand vous voulez. »                                  |
| Coût            | Serveur, domaine, e-mails. IA incluse : seulement avec un plafond (G4)                                                           |

**Ce qui ne change pas** : toute la partie 2. Gratuit ne veut pas dire sans responsabilité. Le droit d'ouvrir avant l'immatriculation, et la personne qui s'engage : **à confirmer avec un juriste de votre pays**.

**Attention** : une fois le nom, l'adresse et le pays remplis (A3), le verrou des ventes se lève. Pour rester gratuit, ne posez pas la clé SasPay réelle (`sk_live_`). Les trois voies possibles sont comparées dans `docs/launch/KICHUB-JURIDIQUE.md`.

**À éviter** : dons, paiement « de la main à la main », prévente. Tout cela peut compter comme une vente.

**Passer à la vente** quand : la société existe, la partie 3 est finie, un achat et un remboursement réels ont réussi, et au moins dix inconnus sont revenus d'eux-mêmes. Prévenez les inscrits avant, et ne facturez personne sans un nouvel achat volontaire.

**Les cinq premiers gestes, dans l'ordre**

1. Renouveler les accès du serveur (C1).
2. Créer le registre privé (A1) et choisir qui répond du service (A2).
3. Écrire au juriste avec les neuf questions (A4).
4. Brancher les e-mails (B1, B2) et la surveillance (D5).
5. Laisser le développement finir A5 à A8, B4, B5, C3, C5, C6, D1, D3, D4, D6, D7, D9, D10 et F4.

---

## Ce que ce dossier ne prouve pas

- Aucun compte n'a été créé et aucune analyse n'a été lancée en ligne pour l'écrire.
- Les tests n'ont pas été rejoués. Les lignes « dans le code » décrivent une lecture, pas un essai.
- « Aucun trouvé » veut dire : cherché dans `apps` et `packages`, sans résultat.
- L'état des comptes SasPay, Cloudflare, SpaceMail et de la société vient de vous ou reste NON VÉRIFIÉ.
- Les points de droit sont des principes généraux, pas un avis juridique.

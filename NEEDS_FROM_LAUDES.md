# Ce qu'il me faut de vous

Aucun de ces points ne bloque la refonte. Ne collez jamais un secret dans une conversation ni dans ce fichier.

| Besoin                                      | Pourquoi                                                                                                                                                   | Où le faire                                                                                |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Identité du vendeur (voir plus bas)         | Les pages légales affichent « À compléter » en production                                                                                                  | Le texte est dans `apps/web/src/pages/Legal.tsx`. Donnez-moi les mentions, je les pose     |
| Confirmation de l'adresse du serveur nginx  | `TRUSTED_PROXY_IPS` vaut l'adresse publique de proofcore.online. Si nginx sort par une autre adresse, tous les visiteurs partagent la même limite de scans | `apps/api/wrangler.toml`                                                                   |
| Service d'envoi d'e-mails                   | Sans lui, pas de vérification d'adresse ni de réinitialisation                                                                                             | `wrangler secret put` pour la clé choisie                                                  |
| Secrets GitHub de sauvegarde                | La sauvegarde quotidienne de la base échoue                                                                                                                | Réglages du dépôt, Secrets and variables, Actions                                          |
| Publication npm 0.6.3                       | npm sert encore 0.6.0                                                                                                                                      | `npm publish` depuis votre compte                                                          |
| Offres commerciales définitives             | La page Tarifs affiche les offres du code                                                                                                                  | Validation des montants                                                                    |
| Clé d'un fournisseur d'IA pour l'IA incluse | En local, l'IA est un faux modèle qui répond toujours le même texte en anglais. Sans clé, la visite choisit ses parcours par règles                        | `wrangler secret put MANAGED_AI_API_KEY`, puis `MANAGED_AI_PROVIDER` et `MANAGED_AI_MODEL` |

## Connexion avec Google et GitHub

Le code est prêt. Chaque bouton reste caché tant que les deux valeurs de son fournisseur ne sont pas posées. Vous pouvez activer l'un sans l'autre. Le parcours chez les vrais fournisseurs est **NON VÉRIFIÉ** : il faut vos comptes.

Ne collez jamais un « client secret » dans une conversation, dans ce fichier ou dans le dépôt, qui est public.

### 1. Google

1. Ouvrez https://console.cloud.google.com et créez (ou choisissez) un projet « PROOFCORE ».
2. Dans **Google Auth Platform** (ou **API et services, Écran de consentement OAuth**), renseignez le nom PROOFCORE, l'e-mail d'assistance et l'audience **Externe**.
3. Domaine autorisé : `proofcore.online`. Page d'accueil : `https://proofcore.online`. Confidentialité : `https://proofcore.online/legal/privacy`. Conditions : `https://proofcore.online/legal/terms`.
4. Autorisations (scopes) : seulement `openid`, `email` et `profile`.
5. Créez un client OAuth de type **Application Web**, avec ces deux **URI de redirection autorisés**, au caractère près :
   - `https://proofcore.online/api/auth/oauth/google/callback`
   - `http://localhost:8787/api/auth/oauth/google/callback`
6. Laissez « Origines JavaScript autorisées » vide.
7. Tant que l'application est en mode « Test », seuls les utilisateurs de test que vous ajoutez peuvent se connecter. Publiez-la pour ouvrir à tous.

### 2. GitHub

Une OAuth App GitHub se règle avec une seule adresse de retour : créez-en deux, une pour la production, une pour le local.

1. Ouvrez https://github.com/settings/developers, puis **OAuth Apps**, **New OAuth App**.
2. Production : nom `PROOFCORE`, page d'accueil `https://proofcore.online`, **Authorization callback URL** `https://proofcore.online/api/auth/oauth/github/callback`.
3. Local : nom `PROOFCORE local`, page d'accueil `http://localhost:5173`, **Authorization callback URL** `http://localhost:8787/api/auth/oauth/github/callback`.
4. Dans chaque application, **Generate a new client secret**.

### 3. Les valeurs

| Variable               | Contenu                        |
| ---------------------- | ------------------------------ |
| `GOOGLE_CLIENT_ID`     | ID client Google               |
| `GOOGLE_CLIENT_SECRET` | Code secret du client Google   |
| `GITHUB_CLIENT_ID`     | Client ID de l'application     |
| `GITHUB_CLIENT_SECRET` | Client secret de l'application |

- **Production** (Worker Cloudflare), depuis `apps/api`, une commande par variable, la valeur est demandée sans s'afficher : `npx wrangler secret put GOOGLE_CLIENT_ID`, puis les trois autres.
- `OAUTH_CALLBACK_ORIGIN` vaut déjà `https://proofcore.online` dans `apps/api/wrangler.toml`. Ce n'est pas un secret. S'il change, changez aussi les adresses de retour ci-dessus.
- Avant de déployer l'API, appliquez les migrations : `npx wrangler d1 migrations apply proofcore --remote`. Elles contiennent `0035_oauth_identities.sql`.
- **Local** : les mêmes noms dans `.env` à la racine (ignoré par Git), avec l'application GitHub « local ». L'API ne lit pas ce fichier seule : lancez `set -a; source .env; set +a` dans le terminal avant `pnpm dev:stack`. Ne posez pas `OAUTH_CALLBACK_ORIGIN`.

### 4. Vérifier

1. `https://proofcore.online/api/auth/providers` doit répondre `true` pour chaque fournisseur réglé.
2. Dans une fenêtre privée, créez un compte avec chaque bouton : vous devez arriver sur l'accueil guidé.

### 5. À savoir

Un compte existant dont l'adresse n'a jamais été confirmée n'est pas relié automatiquement : sinon, quelqu'un pourrait créer un compte avec l'adresse d'un autre et garder l'accès. La personne confirme d'abord son adresse avec « Mot de passe oublié », ce qui demande le service d'envoi d'e-mails listé plus haut. Sans lui, vos comptes actuels à mot de passe ne pourront pas utiliser ces boutons, les nouveaux si.

## Paiement par carte avec SasPay

Ce que dit leur documentation officielle, relue le 15 décembre 2026 :

- **Carte : oui** (Visa et Mastercard, par Stripe), **en dollars seulement**, sur leur page sécurisée. Le code envoie `network: "card"` et reçoit l'adresse de cette page.
- **Mobile Money : oui**, en francs CFA, sur le téléphone du client.
- **Abonnement automatique : non.** Aucune route ne permet de débiter une carte à nouveau. Chaque période est un nouveau paiement. PROOFCORE écrit au client avant la fin, et il renouvelle lui-même.
- **Remboursement par l'API : non.** Il se fait depuis leur tableau de bord.

Un vrai paiement reste **NON VÉRIFIÉ**. Il me faut :

1. **Clé de test** (`sk_test_...`, droit `PAYIN` ou `BOTH`) et **secret de webhook** : `npx wrangler secret put SASPAY_API_KEY` et `npx wrangler secret put SASPAY_WEBHOOK_SECRET`, depuis `apps/api`.
2. Dans leur tableau de bord, le webhook `https://proofcore.online/api/webhooks/saspay` (adresse à comparer avec `docs/deployment/CONNECTIONS.md`).
3. Demandez-leur si la carte est active sur votre compte, et si l'API de test est `sandbox-api.saspay.me` (leur spécification) ou `api.saspay.me` (`AGENTS.md`). Dans le second cas, posez `SASPAY_BASE_URL`.
4. La clé réelle `sk_live_` attend l'identité du vendeur : voir `docs/launch/KICHUB-JURIDIQUE.md`.

## Identité du vendeur

Les pages publiques disent seulement ce qui est connu : PROOFCORE est une marque de KICHUB, fondée par trois associés. Elles n'affichent plus de liste de manques.

Avant d'encaisser un vrai paiement, la loi demande en général un nom, une adresse et un pays lisibles par l'acheteur. Remplissez-les dans `packages/contracts/src/operator.ts` : ils s'affichent alors tout seuls. Ensuite seulement, passez `salesOpen` à `true`. Sans ces deux étapes, le serveur refuse tout paiement réel.

À décider ensemble avant l'ouverture :

1. Une personne de KICHUB accepte-t-elle de répondre du service tant que la société n'est pas immatriculée ?
2. Faites chercher les marques proches avant tout dépôt. PROOFSCORE existe aux États-Unis en classe 42.
3. Réglez `ALLOW_SANDBOX_BILLING` pour la production avant d'ouvrir au public : voir le registre privé.

## E-mails

Le domaine `proofcore.online` a déjà une messagerie SpaceMail. Il manque :

1. La boîte `support@proofcore.online` : le site et les e-mails la donnent comme contact.
2. Les réglages d'envoi du Worker, une commande par valeur depuis `apps/api` : `npx wrangler secret put SMTP_HOST`, puis `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` et `MAIL_FROM`.
3. Les enregistrements DKIM et DMARC, donnés par SpaceMail, à poser chez votre gestionnaire de domaine. Sans eux, vos reçus risquent d'arriver en indésirables.

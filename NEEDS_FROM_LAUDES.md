# Ce qu'il me faut de vous

Aucun de ces points ne bloque la refonte. Ne collez jamais un secret dans une conversation ni dans ce fichier.

| Besoin                                          | Pourquoi                                                                                                                                                   | Où le faire                                                                                |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Raison sociale, forme, adresse, contact données | Les pages légales affichent « À compléter » en production                                                                                                  | Le texte est dans `apps/web/src/pages/Legal.tsx`. Donnez-moi les mentions, je les pose     |
| Confirmation de l'adresse du serveur nginx      | `TRUSTED_PROXY_IPS` vaut l'adresse publique de proofcore.online. Si nginx sort par une autre adresse, tous les visiteurs partagent la même limite de scans | `apps/api/wrangler.toml`                                                                   |
| Service d'envoi d'e-mails                       | Sans lui, pas de vérification d'adresse ni de réinitialisation                                                                                             | `wrangler secret put` pour la clé choisie                                                  |
| Secrets GitHub de sauvegarde                    | La sauvegarde quotidienne de la base échoue                                                                                                                | Réglages du dépôt, Secrets and variables, Actions                                          |
| Publication npm 0.6.3                           | npm sert encore 0.6.0                                                                                                                                      | `npm publish` depuis votre compte                                                          |
| Offres commerciales définitives                 | La page Tarifs affiche les offres du code                                                                                                                  | Validation des montants                                                                    |
| Clé d'un fournisseur d'IA pour l'IA incluse     | En local, l'IA est un faux modèle qui répond toujours le même texte en anglais. Sans clé, la visite choisit ses parcours par règles                        | `wrangler secret put MANAGED_AI_API_KEY`, puis `MANAGED_AI_PROVIDER` et `MANAGED_AI_MODEL` |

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

La page `/app/billing/checkout` est prête et testée avec le faux fournisseur de paiement. Un vrai paiement par carte reste **NON VÉRIFIÉ**. PROOFCORE ne demande jamais le numéro de carte : il se saisit sur la page de SasPay.

1. **Clé de test** (`sk_test_...`) et **secret de webhook**, depuis le tableau de bord SasPay. Posez-les avec `npx wrangler secret put SASPAY_API_KEY` et `npx wrangler secret put SASPAY_WEBHOOK_SECRET`, depuis `apps/api`. La clé doit avoir le droit `PAYIN` ou `BOTH`. Restez en test tant que le parcours n'est pas validé.
2. **Carte bancaire** : demandez à SasPay si la carte est activée sur votre compte marchand et si elle s'affiche sur la page ouverte par `POST /checkout-sessions/`. Leur documentation ne le dit pas clairement pour cette page.
3. **Adresse de l'API de test** : avec une clé `sk_test_`, le code appelle `https://sandbox-api.saspay.me/api/v1`, comme l'indique leur spécification. `AGENTS.md` demande `https://api.saspay.me/api/v1`. Si SasPay confirme la seconde, posez `SASPAY_BASE_URL`.
4. **Liste blanche d'IP** : inutile pour encaisser. SasPay ne la demande que pour les retraits, que PROOFCORE ne fait pas.
5. **Décision** : après un paiement refusé, le même espace ne peut pas repayer la même offre et la même durée avant le mois suivant (règle déjà présente, contre les doubles débits). Dites-moi si vous voulez autoriser une nouvelle tentative.

# Ce qu'il me faut de vous

Aucun de ces points ne bloque la refonte. Ne collez jamais un secret dans une conversation ni dans ce fichier.

| Besoin                                      | Pourquoi                                                                                                                                                   | Où le faire                                                                                |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Identité du vendeur (voir plus bas)         | Les pages légales affichent « À compléter » en production                                                                                                  | Le texte est dans `apps/web/src/pages/Legal.tsx`. Donnez-moi les mentions, je les pose     |
| Confirmation de l'adresse du serveur nginx  | `TRUSTED_PROXY_IPS` vaut l'adresse publique de proofcore.online. Si nginx sort par une autre adresse, tous les visiteurs partagent la même limite de scans | `apps/api/wrangler.toml`                                                                   |
| DMARC et DKIM du domaine                    | Sans eux, les reçus et les liens de connexion risquent d'arriver en indésirables                                                                           | Section « E-mails » plus bas                                                               |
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

- **Production** : sur le serveur, avec la commande de la section « Poser un secret sur le serveur » plus bas, une fois par variable. Puis redémarrez le conteneur (même section).
- `OAUTH_CALLBACK_ORIGIN` vaut `https://proofcore.online` par défaut dans `docker-compose.yml`. Ce n'est pas un secret. Ne le posez que s'il change, et changez alors aussi les adresses de retour ci-dessus.
- **Local** : les mêmes noms dans `.env` à la racine (ignoré par Git), avec l'application GitHub « local ». L'API ne lit pas ce fichier seule : lancez `set -a; source .env; set +a` dans le terminal avant `pnpm dev:stack`. Ne posez pas `OAUTH_CALLBACK_ORIGIN`.

### 4. Vérifier

1. `https://proofcore.online/api/auth/providers` doit répondre `true` pour chaque fournisseur réglé.
2. Dans une fenêtre privée, créez un compte avec chaque bouton : vous devez arriver sur l'accueil guidé.

### 5. À savoir

Un compte existant dont l'adresse n'a jamais été confirmée n'est pas relié automatiquement : sinon, quelqu'un pourrait créer un compte avec l'adresse d'un autre et garder l'accès. La personne confirme d'abord son adresse avec « Mot de passe oublié ».

Quand un bouton est relié à un compte existant, le titulaire reçoit un e-mail. Un compte créé avec Google ou GitHub n'a pas de mot de passe : pour supprimer son compte, la personne en choisit d'abord un avec « Mot de passe oublié ».

## Paiement par carte avec SasPay

Ce que dit leur documentation officielle, relue le 15 décembre 2026 :

- **Carte : oui** (Visa et Mastercard, par Stripe), **en dollars seulement**, sur leur page sécurisée. Le code envoie `network: "card"` et reçoit l'adresse de cette page.
- **Mobile Money : oui**, en francs CFA, sur le téléphone du client.
- **Abonnement automatique : non.** Aucune route ne permet de débiter une carte à nouveau. Chaque période est un nouveau paiement. PROOFCORE écrit au client avant la fin, et il renouvelle lui-même.
- **Remboursement par l'API : non.** Il se fait depuis leur tableau de bord.

**L'adresse décide si l'argent est réel, pas la clé** (leur page « Sandbox », relue le 27 décembre 2026) : `sandbox-api.saspay.me` est l'essai, `api.saspay.me` débite pour de vrai, même avec une clé `sk_test_`. Laissez donc `SASPAY_BASE_URL` **vide** : PROOFCORE choisit l'adresse d'essai pour une clé `sk_test_` et l'adresse réelle pour une clé `sk_live_`.

Un paiement par SasPay, même d'essai, reste **NON VÉRIFIÉ** tant qu'aucune clé n'est posée.

### Essai, sans argent

1. Sur `app.saspay.me`, passez le sélecteur sur **Sandbox**. Ce compte est séparé du compte réel et ne demande pas de pièces d'identité.
2. Rubrique **Développeur** : créez une clé d'environnement **SANDBOX**, droit `PAYIN`. Elle commence par `sk_test_` et ne s'affiche qu'une fois.
3. Rubrique **Webhooks** : ajoutez `https://proofcore.online/api/webhooks/saspay`, avec les événements `transaction.created`, `transaction.success`, `transaction.failed` et `transaction.cancelled`. Le secret ne s'affiche qu'une fois. S'il est perdu : « Changer le secret ».
4. Posez `SASPAY_API_KEY`, puis `SASPAY_WEBHOOK_SECRET`, avec la commande de la section « Poser un secret sur le serveur », et redémarrez le conteneur.
5. `curl -s https://proofcore.online/health` doit contenir `"provider":"saspay","configured":true`.
6. Envoyez l'événement de test depuis leur page Webhooks : il doit recevoir une réponse 200.
7. Connecté avec un compte listé dans `ADMIN_EMAILS` (en ligne, les autres comptes ne peuvent pas payer avec une clé d'essai : ce serait une offre gratuite pour tous), payez avec un numéro d'essai. Son dernier chiffre décide du résultat : `0` réussi, `1` refusé, `2` solde insuffisant, `9` reste en attente. Exemple : `+2290197234560`.

### Argent réel

1. Faites valider le compte réel chez SasPay (pièce d'identité, RCCM, IFU). Demandez-leur si la carte est active pour vous.
2. Remplissez l'identité du vendeur, puis `salesOpen` : voir la section suivante. Sans cela, le serveur refuse tout paiement réel.
3. Créez une clé **LIVE** (`sk_live_`) et un webhook dans l'espace **Live** : son secret est différent de celui d'essai. Remplacez les deux valeurs et redémarrez.
4. Faites un petit achat réel et comparez la console PROOFCORE avec le tableau SasPay.

## Identité du vendeur

Les pages publiques disent seulement ce qui est connu : PROOFCORE est une marque de KICHUB, fondée par trois associés. Elles n'affichent plus de liste de manques.

Fait le 27 décembre 2026 : le responsable, l'adresse et le pays sont remplis dans `packages/contracts/src/operator.ts`, et `salesOpen` vaut `true` avec l'accord des associés. À l'immatriculation, ajoutez-y le nom, la forme et le numéro de la société.

À décider ensemble avant l'ouverture :

1. Une personne de KICHUB accepte-t-elle de répondre du service tant que la société n'est pas immatriculée ?
2. Faites chercher les marques proches avant tout dépôt. PROOFSCORE existe aux États-Unis en classe 42.
3. Réglez `ALLOW_SANDBOX_BILLING` pour la production avant d'ouvrir au public : voir le registre privé.

## E-mails

Les envois partent déjà du serveur par SMTP. Les réglages `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` et `MAIL_FROM` vivent dans `/opt/proofcore/secrets.env`. La console `/app/admin/emails` montre chaque message, ses échecs, et envoie un essai à votre propre adresse.

Il vous reste trois choses, chez votre gestionnaire de domaine (là où sont les DNS de `proofcore.online`) :

1. **La boîte `support@proofcore.online`** : le site et les e-mails la donnent comme contact. Vérifiez qu'elle existe dans SpaceMail.
2. **SPF et DKIM** : copiez les enregistrements que SpaceMail affiche pour `proofcore.online` (rubrique domaine ou DNS). Je ne les recopie pas ici : leurs valeurs viennent de votre compte.
3. **DMARC** : ajoutez cet enregistrement, au caractère près.

| Type  | Nom (hôte) | Valeur                                                                   |
| ----- | ---------- | ------------------------------------------------------------------------ |
| `TXT` | `_dmarc`   | `v=DMARC1; p=none; rua=mailto:support@proofcore.online; adkim=r; aspf=r` |

Certains gestionnaires veulent le nom complet : `_dmarc.proofcore.online`. Gardez `p=none` deux semaines : vous recevez des rapports sans rien bloquer. Si les rapports montrent que vos envois passent SPF ou DKIM, remplacez `p=none` par `p=quarantine`.

Pour vérifier, depuis n'importe quel terminal : `dig +short TXT _dmarc.proofcore.online`.

Variable facultative : `MAIL_MAX_PER_MINUTE` (30 par défaut) limite les messages confiés au serveur SMTP par minute. Le reste attend son tour, sans se perdre.

## Poser un secret sur le serveur

Le plus simple, depuis votre ordinateur, dans le dossier du projet. Rien ne s'affiche, l'ancien fichier est gardé, et les anciens réglages reviennent si le site ne confirme pas :

```bash
./deploy/poser-secrets.sh connexion ~/Téléchargements/client_secret_….json
```

```bash
./deploy/poser-secrets.sh saspay
```

Pour l'argent réel, sans rien taper : `./deploy/poser-secrets.sh saspay-reel`, copiez la clé, puis collez chez SasPay, dans « Secret de signature », la valeur que la commande a mise dans le presse-papiers.

Pour toute autre variable, à la main :

Connectez-vous au serveur comme d'habitude (`ssh`), puis lancez ceci, en remplaçant `NOM` par le nom de la variable (par exemple `GOOGLE_CLIENT_SECRET`). La valeur est demandée sans s'afficher, et n'entre ni dans l'historique ni dans le dépôt.

```bash
sudo bash -c 'n=NOM; f=/opt/proofcore/secrets.env; read -rsp "Valeur de $n : " v; echo; sed -i "/^$n=/d" "$f"; printf "%s=%s\n" "$n" "'"'"'$v'"'"'" >> "$f"; chmod 600 "$f"; echo "$n posé."'
```

La valeur est enregistrée entre apostrophes, pour que `docker compose` ne touche pas aux caractères comme `$`. Elle ne doit donc pas contenir d'apostrophe (les clés Google, GitHub et SasPay n'en ont pas).

Après la dernière variable, redémarrez le conteneur pour qu'il les lise :

```bash
cd /opt/proofcore/app && sudo docker compose --env-file /opt/proofcore/secrets.env up -d --no-build
```

Pour vérifier qu'une variable est posée sans afficher sa valeur : `sudo grep -c '^NOM=' /opt/proofcore/secrets.env` doit répondre `1`.

## Relier GitHub pour que l'assistant corrige un projet (facultatif)

La fonction est en ligne. Pour l'essayer sur un vrai dépôt, j'ai besoin que vous fassiez ceci (je ne peux pas le faire à votre place, et le jeton ne doit jamais passer par le chat) :

1. Créez un jeton à accès limité : https://github.com/settings/personal-access-tokens/new. Choisissez seulement le dépôt voulu, avec « Contents » et « Pull requests » en lecture et écriture.
2. Collez-le dans PROOFCORE, **Réglages → GitHub**, puis reliez le dépôt sur la page du projet.

Tant que ce n'est pas fait, le passage par le vrai GitHub reste NON VÉRIFIÉ : les tests utilisent un faux GitHub.

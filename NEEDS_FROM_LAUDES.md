# Ce qu'il me faut de vous

Aucun de ces points ne bloque la refonte. Ne collez jamais un secret dans une conversation ni dans ce fichier.

| Besoin | Pourquoi | Où le faire |
| --- | --- | --- |
| Raison sociale, forme, adresse, contact données | Les pages légales affichent « À compléter » en production | Le texte est dans `apps/web/src/pages/Legal.tsx`. Donnez-moi les mentions, je les pose |
| Confirmation de l'adresse du serveur nginx | `TRUSTED_PROXY_IPS` vaut l'adresse publique de proofcore.online. Si nginx sort par une autre adresse, tous les visiteurs partagent la même limite de scans | `apps/api/wrangler.toml` |
| Service d'envoi d'e-mails | Sans lui, pas de vérification d'adresse ni de réinitialisation | `wrangler secret put` pour la clé choisie |
| Secrets GitHub de sauvegarde | La sauvegarde quotidienne de la base échoue | Réglages du dépôt, Secrets and variables, Actions |
| Publication npm 0.6.3 | npm sert encore 0.6.0 | `npm publish` depuis votre compte |
| Offres commerciales définitives | La page Tarifs affiche les offres du code | Validation des montants |

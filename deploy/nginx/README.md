# nginx — ce que le serveur sert réellement

Ces fichiers sont la copie versionnée de la configuration en production sur
`104.237.11.45`. Ils étaient jusqu'ici uniquement sur la machine : une modification faite
à la main un soir de panne ne laissait aucune trace, et personne ne pouvait la relire.

- `nginx.conf` → `/etc/nginx/nginx.conf` (upstreams, rate limiting, journalisation) ;
- `sites-enabled/00-proofcore-http.conf` → redirections HTTP et défis ACME ;
- `sites-enabled/10-proofcore-https.conf` → le vhost applicatif (TLS, en-têtes, cache) ;
- `snippets/proofcore-ops.conf` → les `location` partagées, dont `/api/`, `/v1/`,
  les cinq routes n8n et le micro-cache.

## Publier une modification

```bash
sudo cp deploy/nginx/snippets/proofcore-ops.conf /etc/nginx/snippets/
sudo nginx -t && sudo systemctl reload nginx
```

`nginx -t` avant `reload`, toujours : un rechargement avec une syntaxe cassée laisse la
production sur l'ancienne configuration, mais un `restart` la laisserait à terre.

## Le sens de ces règles

Le vhost est écrit pour un site derrière Cloudflare : `real_ip` reconstruit l'adresse du
visiteur (sinon tout le monde paraît venir des IP Cloudflare et le rate limiting
punirait des innocents), et l'`ssl_client_certificate` accepte le certificat d'origine
Cloudflare en plus des clients publics.

`/hooks/n8n/` est volontairement étroit : cinq routes **exactes** (paiements, bienvenue,
mot de passe, reçu, vérification), `POST` uniquement, 64 ko. Pas de préfixe : un workflow
ajouté demain ne s'expose pas par accident. n8n écoute sur `127.0.0.1:5678` et n'est
jamais joignable autrement ; chaque workflow vérifie la signature HMAC dans son premier
nœud et répond `401` sinon. Tout le reste de `/hooks/` répond 404 plutôt que de renvoyer
l'application — un `200` HTML ressemblerait à un webhook accepté.

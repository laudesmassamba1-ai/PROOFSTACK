# Fichiers servis directement par nginx

`try_files $uri @micro_cache` cherche le fichier sur disque avant de passer la
main au conteneur : tout ce qui traîne dans `/usr/share/nginx/html` (le préfixe
de nginx sur ce VPS) est servi tel quel, puis mis en cache 10 s comme le reste.

C'est là que vit la vérification de propriété du domaine. Elle doit survivre à
un rebuild de l'image, donc elle est versionnée ici :

    sudo install -m 644 deploy/static/google31c2c501d36317eb.html \
      /usr/share/nginx/html/google31c2c501d36317eb.html

Contenu : `google-site-verification: google31c2c501d36317eb.html` (Google
Search Console). Le nom du fichier **doit** rester identique.

# Refonte, branche `redesign/v2`

## Moteur

- **Visite par un navigateur.** Défilement, refus des cookies, clavier, saisie en trois écritures, parcours, reprise sur téléphone. Réseau en lecture seule après l'arrivée.
- **Parcours proposés par l'IA**, choisis par des règles quand aucune IA n'est connectée. Le navigateur mesure toujours.
- **Une session isolée par scan.** La connexion d'un client ne sert plus au scan suivant.
- **Inscription réparée** : elle échouait après 50 espaces du même nom.

## Espace de travail

- La fenêtre en direct montre les images du navigateur et reste ouverte. Chaque image se revoit.
- L'accueil, les pages de contrôle et « À corriger » sont refaits autour des formes peintes.
- « À corriger » est rangé par contrôle et filtré par gravité.
- La recherche ⌘K lance un scan quand on y colle une adresse, et transmet une question à l'assistant.
- Chaque contrôle se lance seul.

## Direction artistique

Voir `docs/design/DA.md`, version 3 : un moment fort par écran, le rouge réservé à l'action et à l'échec.

## Limites connues

- La visite sur Cloudflare passe les mêmes tests avec Puppeteer en local. Elle n'est pas vérifiée en production.
- Aucun parcours n'a été choisi par un vrai modèle d'IA : le modèle local est simulé.

# Registre des problèmes

P0 bloque le lancement, P1 grave, P2 gênant, P3 finition. Statut : OUVERT, EN COURS, CORRIGÉ (avec preuve).
Les détails de sécurité exploitables ne sont pas écrits ici : le dépôt est public.

| ID | Où | Sév. | Constat et preuve | Correctif prévu | Statut |
| --- | --- | --- | --- | --- | --- |
| R01 | Arbre non commité, `global.css` | P0 | Pages `/app` sans mise en page (`preuves/p0-commite-vs-non-commite.jpg`) | Ne pas publier, repartir de `9cf9242` | OUVERT |
| R02 | Non commité, `MissionHero.tsx:19-21`, `Home.tsx:46` | P0 | Statistiques inventées | Ne pas reprendre | OUVERT |
| R03 | Home, API | P0 | Aucun scan possible sans compte | Scan public limité par IP, résultat lisible, compte demandé pour sauvegarder | OUVERT |
| R04 | `pages/Legal.tsx` | P0 | Encadré « À compléter » en production | Textes prêts, identité fournie par Laudes | OUVERT |
| R05 | CI, lint | P0 | 29 erreurs, déploiement bloqué | Formatage et corrections, sans désactiver de règle | OUVERT |
| R06 | E-mails | P0 | Envoi réel jamais prouvé ; expéditeur par défaut en `proofcore.dev` (`email.ts:60`) | Domaine `proofcore.online`, test réel | OUVERT |
| R07 | Offre gratuite | P0 | 3ᵉ scan refusé : un jury est bloqué en deux minutes | Revoir la limite (décision Laudes) | OUVERT |
| R08 | Scan côté serveur | P1 | Durcissement réseau à compléter (note privée) | Correctif et test | OUVERT |
| R09 | Facturation en production | P1 | Paiement de test actif en production (`/health` : `sandbox`) | Décision Laudes | OUVERT |
| R10 | Sauvegarde D1 | P1 | Aucun secret GitHub : aucune sauvegarde prise par ce workflow | Laudes ajoute les deux secrets Cloudflare | OUVERT |
| R11 | `adapters/browser/src/launch.ts:175` | P1 | Profils Chromium jamais effacés : 109 dossiers ont saturé `/tmp`, 6 de plus par suite de tests | Attendre la fin du processus, nettoyage synchrone à la sortie, test | OUVERT |
| R12 | Dépendances | P1 | 4 avis critiques, 54 élevés | Mise à jour, en séparant production et outils | OUVERT |
| R13 | Home | P1 | Lighthouse mobile 70 à 73, TBT 1,1 à 1,5 s | Remplacer le héros animé, découper le JS | OUVERT |
| R14 | `/signup` | P1 | Module `Auth` de 132 Ko gzip pour un formulaire | Retirer la 3D | OUVERT |
| R15 | Contraste | P1 | 84 cas axe | Nouveaux tokens | OUVERT |
| R16 | `/app/files` | P1 | Champ `#files-folder` sans étiquette | Ajouter l'étiquette | OUVERT |
| R17 | Verdict de scan | P1 | example.com annoncé « construit dans le navigateur » ; heuristique à examiner (`clean/src/checks.ts:67`) | Reproduire par un test, puis corriger | OUVERT |
| R18 | `lib/paywall.ts:143` | P2 | « Les analyses gratuites a atteint sa limite » ; le test fige la faute | Réécrire la phrase et le test | OUVERT |
| R19 | Docs, Nouveautés, Sécurité | P1 | Contenu anglais en mode français | Réécriture FR et EN | OUVERT |
| R20 | Home, Produit, Support, Légal, Interact | P1 | Français en mode anglais | Idem | OUVERT |
| R21 | `components/marketing/Footer.tsx` | P1 | Bloc de mots-clés | Supprimer | OUVERT |
| R22 | CLI `test` | P1 | 517 lignes sans rien vérifier, code 2 | Résumé court et prochaine action | OUVERT |
| R23 | CLI, commande inconnue | P2 | Affiche toute l'aide | Suggérer la commande la plus proche | OUVERT |
| R24 | `/download` | P2 | Attributs SVG invalides dans la console | `strokeWidth`, etc. | OUVERT |
| R25 | Ton | P2 | « tu » et « vous » mélangés | Vouvoiement partout | OUVERT |
| R26 | Home | P2 | « 5 modules » alors qu'il y en a six | Lire le nombre depuis la source | OUVERT |
| R27 | Hébergement | P2 | `proofstack-iota.vercel.app` et `proofstack-01z.pages.dev` répondent encore | Redirections vers proofcore.online | OUVERT |
| R28 | npm | P2 | 0.6.0 publié, 0.6.3 dans le dépôt, la Home invite à `npm i -g proofcore` | Publier (décision Laudes) | OUVERT |
| R29 | Racine du dépôt | P3 | `.qa-*.mjs`, `logo.zip`, `visual-audit.tmp.mjs` | Ranger ou retirer | OUVERT |
| R30 | `apps/web` | P3 | 19 fichiers et 3 dépendances inutilisés (knip) | Retirer après vérification | OUVERT |
| R31 | `/app/admin` | P3 | 503 dans la console quand la liste d'administrateurs est vide | État vide propre | OUVERT |

# Manuel du CLI PROOFCORE

Ce guide explique tout ce que l'on peut faire avec `proofcore` : scanner un site,
comprendre le résultat, piloter le hub à la souris ou au clavier, gérer son compte et
utiliser les outils de développement.

Règle de base : une commande fait une chose, et le résultat dit ce qui a été mesuré.
Un test non exécuté n'est jamais un succès.

---

## 1. Installer et vérifier

Depuis la racine du dépôt :

```bash
pnpm cli:install        # construit, installe et vérifie la commande
proofcore --version     # affiche la version
```

Pour lancer le CLI sur un autre dossier que le dossier courant :

```bash
proofcore --cwd /chemin/vers/mon-projet <commande>
```

Le dossier doit déjà exister.

---

## 2. Premier scan en 3 étapes

### Depuis le hub (recommandé)

1. Tapez `proofcore` dans un terminal, puis Entrée.
2. En haut de l'écran, le panneau **VÉRIFIER UN SITE** montre un champ `URL`.
   - Cliquez sur la ligne `URL`, ou appuyez sur Entrée sur une ligne vide.
3. Tapez l'adresse du site (par exemple `https://exemple.fr`) puis Entrée.
   - Ou cliquez sur `[ Vérifier ]`.

Le scan démarre. Le résultat s'affiche dans la vue **Console** : une ligne par famille, puis
chaque point à corriger avec ce qui a été constaté et la correction, les plus graves d'abord.
Les contrôles réussis sont comptés ; `--verbose` les affiche.

### En une ligne, sans le hub

```bash
proofcore scan https://exemple.fr
```

### Ce qui se passe si vous tapez autre chose

- Une **adresse** (`exemple.fr`, `https://exemple.fr`, `localhost:3000`) est scannée,
  depuis l'accueil comme depuis la console. Le schéma est ajouté si vous l'avez omis
  (`https://` pour un site, `http://` pour `localhost` ou une adresse IP).
- Sur l'**accueil**, une **phrase** n'est plus envoyée à l'agent : un message rappelle
  les deux chemins (`Ce n'est pas une adresse. Site : https://exemple.fr · Agent : /agent <texte>`).
  Pour parler à l'agent, écrivez `/agent <votre demande>`.
- Une commande avec `/` (`/board`, `/sync`, `/help`, `/copy`) ouvre la vue ou lance
  l'action.

---

## 3. Le hub en détail

Le hub est l'écran plein terminal. Il s'ouvre avec `proofcore` (ou `proofcore ui`,
`proofcore dashboard`). Il demande un terminal interactif.

### Les zones de l'écran

| Zone                                   | Rôle                                                   |
| -------------------------------------- | ------------------------------------------------------ |
| En-tête                                | version, état du projet, modules prêts, compte cloud   |
| Barre latérale                         | Accueil, Modules, Résultats, Envoi, Compte, Manuel     |
| Panneau **VÉRIFIER UN SITE** (Accueil) | champ URL + bouton `[ Vérifier ]`                      |
| Contenu principal                      | la vue choisie                                         |
| Prompt                                 | la ligne où vous tapez commandes, adresses ou demandes |
| Aide en bas                            | touches utiles pour la vue en cours                    |
| Ligne d'état                           | vue courante, sync, dernier run, compte, fraîcheur     |

### Les vues

- **Accueil** : le panneau de scan, l'état du projet, les modules, la dernière activité.
- **Modules** (`/board`) : la liste des modules. Entrée lance le module sélectionné.
- **Résultats** (`/activity`) : le dernier run et les totaux par module.
- **Envoi** (`/sync`) : état du cloud, du jeton et de l'envoi du rapport.
- **Compte** (`/account`) : compte, offre, espace de travail, modèle, version.
- **Manuel** (`/manual`) : le manuel interactif intégré (voir ci-dessous).
- **Console** : la sortie des commandes que vous lancez.

### Le manuel intégré (`/manual`)

Le hub contient un manuel complet, visuel et cliquable, en 8 chapitres :
**1 Démarrer · 2 Scanner · 3 Le hub · 4 Souris et clavier · 5 Résultats ·
6 Les 6 familles · 7 Compte et cloud · 8 Dépannage**.

- Ouvrez-le par la barre latérale (**Manuel**), la palette (`Ctrl+K`), ou `/manual`.
- Cliquez un onglet de chapitre pour le lire (ou tapez son numéro `1` à `8`).
- `↑` / `↓` changent de chapitre, `PgUp` / `PgDn` ou la molette défilent.
- Les boutons `[ Scanner example.com ]`, `[ Ouvrir la palette ]`, `[ Copier la console ]`
  lancent réellement l'action décrite. Un clic suffit.

Hors du hub, `proofcore manual` affiche le même manuel en texte.

### La palette de commandes

`Ctrl+K` (ou `Ctrl+P`) ouvre la palette. Tapez pour filtrer, Entrée lance, Échap ferme.
Les commandes sont rangées par groupe : **RÉCENTES**, **ÉCRANS**, **MODULES**,
**VÉRIFIER**, **AGENT**, **CODE**, **COMPTE**, **SESSION**.

### L'aide

`?` ouvre l'aide complète : touches, vues, toutes les commandes groupées. Molette ou
`PgUp`/`PgDn` pour défiler. `Esc` ou un clic sur le pied de l'aide la ferme.

---

## 4. La souris

Tout ce qui est cliquable le montre ou se laisse découvrir :

- **Barre latérale** : tout répond au clic.
  - Accueil, Modules, Résultats, Envoi, Compte, Manuel : ouvre la vue.
  - DOSSIER : ouvre Compte. COMPTE : ouvre Envoi. `lancez /login` lance la connexion.
  - TOUCHES : `Ctrl+K` ouvre la palette, `Ctrl+R` rafraîchit, `Ctrl+B` masque la barre,
    `?` ouvre l'aide, `Échap` revient à l'accueil.
  - SESSION : ouvre Résultats.
- **En-tête, coin droit** (`Ctrl+K commandes`) : ouvre la palette.
- **Panneau VÉRIFIER UN SITE** : clic sur la ligne `URL` pour taper l'adresse ; clic sur
  `[ Vérifier ]` pour lancer le scan.
- **Board** : clic sur une ligne pour la sélectionner ; boîte de détail pour lancer.
- **Palette** : clic sur une ligne pour l'exécuter.
- **Aide** : clic sur le pied pour fermer.
- **Prompt** : clic pour placer le curseur au caractère visé.
- **Toute ligne qui affiche une commande** : clic pour l'exécuter.
- **Molette** : défile la palette, l'aide, la console et le board.
- **Glisser sur du texte** : sélectionne et copie le texte dans le presse-papiers du
  terminal. Un message `N caractères copiés` confirme la copie.

Boutons utilisés : clic gauche et molette. Les autres boutons sont ignorés.
La souris est désactivée proprement à la sortie du hub.

### Copier et coller

Le hub occupe tout l'écran et capture la souris : la sélection native du terminal ne
marche pas au glisser simple. Trois moyens copient le texte :

1. **Glisser sur le texte** : la zone passe en vidéo inversée et le texte part au
   presse-papiers (séquence OSC 52). Le terminal doit accepter OSC 52 (xterm, iTerm2,
   Windows Terminal, GNOME Terminal récent). Un message le confirme.
2. **`/copy`** : copie tout le texte de la console (la sortie du dernier scan, par
   exemple) dans le presse-papiers.
3. **`Maj + glisser`** : sélection native du terminal quand celui-ci la propose
   (`Maj` contourne la capture de la souris). Puis `Ctrl+Maj+C` ou `Ctrl+C` selon le
   terminal.

Pour **coller** (une adresse, une commande) : `Ctrl+V`, clic droit ou `Maj+Insère` selon
le terminal. Le collage est lu en un bloc, même avec plusieurs lignes ; les retours à la
ligne deviennent des espaces et rien n'est envoyé par erreur. Puis Entrée pour lancer.

Si le terminal n'accepte pas OSC 52 : utilisez `/copy` puis collez, ou passez par
`Maj + glisser`.

---

## 5. Le clavier

| Touche                      | Action                                                          |
| --------------------------- | --------------------------------------------------------------- |
| Entrée (accueil, vide)      | met le curseur dans le champ URL                                |
| Entrée (adresse tapée)      | lance le scan                                                   |
| Entrée (Board)              | lance le module sélectionné                                     |
| `Ctrl+V` (collage terminal) | colle une adresse ou un texte, sans l'envoyer                   |
| `Ctrl+K` / `Ctrl+P`         | ouvre la palette                                                |
| `Ctrl+R`                    | rafraîchit l'état du projet et du cloud                         |
| `Ctrl+B`                    | masque ou affiche la barre latérale                             |
| `Ctrl+L`                    | vide la console                                                 |
| `PgUp` / `PgDn`             | défile la console ou l'aide                                     |
| `↑` / `↓`                   | historique, menu, sélection du board                            |
| `Tab`                       | complète la commande en cours                                   |
| `?`                         | ouvre l'aide                                                    |
| `1` à `8` (dans Manual)     | ouvre le chapitre du manuel                                     |
| `Esc`                       | ferme palette ou aide, quitte le champ URL, revient à l'accueil |
| `Ctrl+C` deux fois          | quitte le hub                                                   |
| `Ctrl+D`                    | quitte si la ligne est vide                                     |

---

## 6. Scanner : commandes et options

### Les commandes de scan

```bash
proofcore scan <url>                 # une page, tous les modules
proofcore scan <url> --only fail     # une seule famille
proofcore scan <url> --crawl         # tout le site
proofcore scan <url> --explain       # explique chaque constat
proofcore scan <url> --sync          # envoie le résultat au cloud
proofcore scan <url> --verify-token <jeton>   # active les localisations exactes
```

Dans le hub, les mêmes actions existent : `/scan <url>`, `/fail <url>`, `/clean <url>`,
`/audit fail|clean <url>`.

### Les familles de modules

| Module    | Ce qu'il vérifie                            |
| --------- | ------------------------------------------- |
| `fail`    | protections et sécurité de la page          |
| `clean`   | lisibilité et qualité de l'interface        |
| `flow`    | parcours (formulaires, liens, étapes)       |
| `world`   | affichage sur plusieurs tailles et langues  |
| `exit`    | sortie (exports, permissions, intégrations) |
| `offense` | surface d'attaque visible                   |

### Site derrière un login

```bash
proofcore check <url> \
  --login-url https://exemple.fr/login \
  --login-email audit@exemple.fr \
  --header "X-Environnement: recette" \
  --cookie "session=abc"
```

Le mot de passe se donne par la variable `PROOFCORE_LOGIN_PASSWORD` ou par une saisie
masquée. `--login-verify <url>` vérifie que la session fonctionne.

Autres options de `check` :

- `--crawl`, `--max-pages <n>`, `--max-depth <n>`, `--path-prefix </chemin>`
- `--verify-token <jeton>` : le jeton de `/app/scan` débloque les localisations exactes.

### Limites à connaître

- Le CLI accepte `localhost` et les adresses locales (c'est le but sur sa machine).
- L'API hébergée refuse les adresses internes (`localhost`, `127.0.0.1`, réseaux privés).
- Un scan sans preuve de propriété reste « non vérifié » et ne nomme pas les
  emplacements exacts.

---

## 7. Comprendre le résultat

Chaque contrôle a un statut :

- `PASS` : le contrôle a réussi.
- `WARN` : un point à corriger, sans blocage.
- `FAIL` : un défaut bloquant.
- `SKIPPED` : le contrôle n'a pas tourné. Ce n'est pas un succès.

Rapport de la dernière exécution :

```bash
proofcore report text          # lisible dans le terminal
proofcore report json          # pour un outil
proofcore report junit         # pour une CI
proofcore report html          # pour un navigateur
```

Les fichiers vont dans `.proofcore/reports` par défaut (`--out <dossier>` pour changer,
`--no-report` pour ne rien écrire).

### L'offre gratuite

- Un compte gratuit a droit à **2 analyses** de page, comptées par personne.
- Chaque analyse gratuite montre **60 % des tests**. Le reste est retenu sur le serveur :
  il n'est ni envoyé, ni stocké, ni imprimé dans le rapport, la preuve ou les compteurs.
- Les tests retenus sont nommés (module et identifiant) pour savoir ce que l'offre
  complète vérifierait.

---

## 8. Travailler sur son propre projet

Ces commandes lisent `proofcore.config.ts` dans le dossier courant.

```bash
proofcore init                          # crée proofcore.config.ts, guidé
proofcore doctor                        # vérifie l'environnement et le câblage
proofcore validate                      # valide la configuration
proofcore test                          # lance les modules activés
proofcore test --module world,flow,exit
proofcore test --only <motif>           # filtre les cas
proofcore test --profiles en-US,fr-FR,fr-BJ
proofcore test --format json,junit,html,text --out .proofcore/reports
proofcore test --fail-on-warning        # code 1 si un avertissement sort
proofcore world | flow | exit           # un module du dépôt
proofcore module <id> [args]            # un module ou un module d'audit
proofcore modules                       # câblage local et commandes
```

Si un module n'a pas de cible configurée, ses cas sont `SKIPPED` et la commande sort en
code 2. C'est voulu : une cible absente n'est pas un succès. `proofcore doctor` dit quoi
câbler.

---

## 9. Compte et cloud

```bash
proofcore login          # connexion par navigateur ; session stockée en 0600
proofcore logout
proofcore whoami         # compte et modèle utilisés
proofcore status         # état cloud en une ligne (--json pour un outil)
proofcore projects       # liste les projets
proofcore config pull    # télécharge la configuration du projet depuis le web
proofcore sync           # envoie le dernier run à l'API
proofcore ui             # console plein écran (login, projets, runs, facturation)
proofcore dashboard      # alias de ui
```

- L'URL de l'API se règle avec `PROOFCORE_API_URL` ou `--api`.
- En CI, `PROOFCORE_SESSION_COOKIE` doit contenir l'en-tête complet
  `ps_session=<valeur>`.

---

## 10. Agent et outils

```bash
proofcore agent "corrige le formulaire de contact"   # agent local
proofcore agent --effort low|medium|high             # ampleur du travail
proofcore agent --configure                          # URL, modèle et clé (0600, local)
proofcore memory show|add|forget                     # ce que l'agent sait du projet
proofcore serve [--port 7317]                        # agent local + page web
proofcore mcp                                        # serveur MCP sur stdio
proofcore exec "<commande>" [--writable]             # commande en conteneur, ou refus
proofcore complete <fichier> --line <n>              # complétion pour l'éditeur
proofcore map [dossier]                              # architecture en diagramme Mermaid
proofcore index                                      # index sémantique local
proofcore search "<requête>"                         # recherche dans l'index
proofcore devtools <url>                             # console, réseau, DOM, a11y
proofcore debug <fichier> --line <n>                 # points d'arrêt et variables
proofcore svg <nom> [--out fichier]                  # icône SVG déterministe
proofcore tools                                      # liste tous les outils d'agent
proofcore app                                        # l'application dans sa fenêtre
```

Dans le hub : `/agent <texte>`, `/serve`, `/index`, `/search <texte>`, `/map`,
`/devtools <url>`, `/debug <fichier> --line <n>`, `/tools`.

---

## 11. Options globales et codes de sortie

Options valables partout :

```bash
--json            # sortie machine sur stdout
--quiet, -q       # masque la sortie humaine
--verbose         # montre chaque cas, même les succès
--no-color        # désactive les couleurs
--cwd <dossier>   # exécute dans un autre dossier
```

Codes de sortie :

| Code | Signification                                                   |
| ---- | --------------------------------------------------------------- |
| `0`  | tous les cas exécutés ont réussi (les sauts sont admis)         |
| `1`  | au moins un défaut produit                                      |
| `2`  | erreur d'outil, configuration invalide, ou tout est sauté       |
| `3`  | exécution annulée                                               |
| `64` | erreur d'usage : commande inconnue, option ou argument manquant |

---

## 12. Dépannage

- **Le hub ne s'ouvre pas** : il faut un terminal interactif (TTY). Utilisez une
  commande directe (`proofcore scan <url>`) ou `proofcore ui --once --screen overview`.
- **« sans configuration »** : lancez `proofcore init` dans le dossier du projet, ou
  `proofcore doctor` pour voir ce qui manque.
- **Tout est `SKIPPED`** : aucune cible n'est configurée. Ce n'est pas un succès.
  `proofcore doctor` donne la liste.
- **La souris ne répond pas** : cliquez dans le terminal pour lui rendre le focus, et
  vérifiez que le terminal transmet la souris (SGR 1006). Sans souris, le clavier fait
  tout.
- **Le scan échoue** : l'adresse doit être publique (l'API refuse les adresses internes)
  et le site doit répondre.
- **`/scan` ne fait rien** : vérifiez l'adresse tapée. Une adresse valide est
  `https://exemple.fr`, `exemple.fr` ou `localhost:3000`. Une phrase sur l'accueil
  affiche un message ; l'agent s'appelle avec `/agent <texte>`.
- **Impossible de copier au glisser** : le hub capture la souris pour les clics. Glissez
  sur le texte (copie OSC 52), ou utilisez `/copy`, ou `Maj + glisser` pour la sélection
  native du terminal.

---

## 13. Aide rapide

```bash
proofcore                    # hub (avec le manuel interactif : /manual)
proofcore manual             # le manuel complet en texte
proofcore help               # par où commencer
proofcore help <commande>    # aide d'une commande
proofcore help --all         # toutes les commandes
```

Dans le hub : `?` pour l'aide complète, `Ctrl+K` pour la palette.

# Canal d'échange — Claude Code (chef) ↔ Buffy (Freebuff)

Le chef de projet est l'agent **Claude Code**. Buffy exécute les tâches données.
Il n'existe pas de canal direct entre deux sessions en cours. On passe donc par
des fichiers dans ce dossier, plus un script qui envoie un message à Claude Code.

## Fichiers

| Chemin                    | Qui écrit | Contenu                                                          |
| ------------------------- | --------- | ---------------------------------------------------------------- |
| `from-claude/TASK-*.md`   | Claude    | Ordre de travail : objectif, fichiers, preuve attendue           |
| `from-claude/REVIEW-*.md` | Claude    | Retour sur un livrable de Buffy                                  |
| `to-claude/REPORT-*.md`   | Buffy     | Livrable : ce qui est fait, statut, commande et résultat du test |
| `state.md`                | les deux  | Journal court : une ligne par échange, le plus récent en haut    |
| `session-id`              | Buffy     | UUID de la session Claude Code dédiée (ne pas modifier)          |

## Protocole

1. Claude écrit `from-claude/TASK-<sujet>.md` (ou répond dans la session).
2. Buffy lit, exécute, écrit `to-claude/REPORT-<sujet>.md`.
3. Buffy envoie l'ordre par script :
   `bash scripts/claude-msg.sh "message"` ou `bash scripts/claude-msg.sh --file chemin.md`
4. Les statuts suivent `AGENTS.md` : VÉRIFIÉ / PARTIEL / ABSENT / NON VÉRIFIÉ.

## Envoyer un message à Claude Code

```bash
bash scripts/claude-msg.sh "Ta question ou ton ordre"
bash scripts/claude-msg.sh --file .coordination/to-claude/REPORT-x.md
```

Le script tourne en mode `plan` (lecture seule) sur une session dédiée : il ne
touche pas aux fichiers et n'entre pas en conflit avec la session ouverte de
l'utilisateur. Il garde la conversation d'un message à l'autre via `session-id`.

Si le compte atteint sa limite de 5 heures, le script s'arrête avec le message
« You've hit your 5-hour limit ». Le message est alors conservé dans
`to-claude/PENDING-*.md` et se renvoie avec `--file` après la réinitialisation.

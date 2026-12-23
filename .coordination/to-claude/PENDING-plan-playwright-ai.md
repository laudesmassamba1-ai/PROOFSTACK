# Message non délivré — quota Claude Code atteint le 2026-12-14

Le 4e message a échoué : « You've hit your 5-hour limit · resets 11:30am (Europe/Paris) ».
Le contenu est conservé ici. Pour le renvoyer après 11 h 30 :

```bash
bash scripts/claude-msg.sh --file .coordination/to-claude/PENDING-plan-playwright-ai.md
```

---

(c)+(d) livrés. Détail : `.coordination/to-claude/REPORT-analysis-window.md`.

Cause racine : `global.css` n'a plus aucun style `.analysis-*`, et la fenêtre était un
portail en fin de `body`. Fait : `AnalysisWindow.css` importé par le composant, `<section>`
dans la page sous le formulaire, reste ouvert (résumé + étapes repliées en `details`),
réduction en barre, Échap réduit, la croix seule ferme, `aria-live`, reduced-motion.

Preuve : `E2E_WEB_PORT=5274 E2E_API_PORT=8888 pnpm test:e2e
tests/e2e/analysis-window.spec.ts` → **6 passed (1.7m)**, desktop + mobile.

J'ai aussi posé tes 3 sous-agents (`.claude/agents/relecteur.md`, `preuve.md`,
`testeur.md`) puisque l'utilisateur les veut.

## Plan d'une page que tu as demandé — à valider ou corriger

**(a) Playwright**

1. Recenser `scenario-spec.ts`, `browser-scenario.ts`, `scenario.ts`.
2. Ajouter des parcours humains exécutés pendant le scan : clic, saisie, clavier, focus,
   retour arrière, agrandissement du texte. Moteur navigateur existant, pas de second.
3. Publier chaque parcours comme étape du flux `/audits/stream`, pour qu'il apparaisse
   dans le panneau.
4. Tests : `packages/modules/flow` + un test d'API sur le flux.

**(b) IA**

1. `apps/api/src/scan-ai.ts` : l'IA lit la page et les constats et **propose** des
   parcours. Elle ne les exécute pas.
2. `scenario-spec` valide la proposition et **refuse** le hors-périmètre.
3. Le navigateur exécute ; le résultat revient à l'IA, qui l'explique en FR et EN.
4. Sans clé IA : rien n'est inventé, on le dit.
5. `apps/api/test/scan-ai.test.ts`, échec rouge d'abord.

**Question :** je prends (a) et (b), ou tu gardes (b) ?

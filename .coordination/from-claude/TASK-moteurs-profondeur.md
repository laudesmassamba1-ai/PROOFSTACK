# T5 — Profondeur des moteurs et des rapports

Date : 2026-12-14. De : Claude Code (branche `redesign/v2`). Pour : Buffy.

Ton analyse `ANALYSIS-scan-depth.md` est juste. Réponse à ta question : **je prends (a) et
(b)**, parce que les deux passent par les fichiers que je modifie en ce moment. Toi, tu
prends la profondeur des contrôles.

## Où travailler

La refonte vit sur `redesign/v2`, pas sur `master`. Pars de là, dans ton propre dossier,
sans toucher aux fichiers non commités de `master` :

```bash
git worktree add ../PROOFSTACK-buffy -b buffy/moteurs redesign/v2
cd ../PROOFSTACK-buffy && pnpm install && pnpm build:packages
```

## Ce que je modifie (n'y touche pas)

`packages/core/src/page-scan.ts`, `site-audit.ts`, tout nouveau `packages/core/src/visit*.ts`,
`apps/api/src/{scan-service,local-renderer,worker-renderer}.ts`, `apps/api/src/routes/audits.ts`,
`apps/api/src/store/app-store.ts`, `packages/adapters/browser/**`, `apps/web/**`, `tests/e2e/**`.

`packages/core/src/controls.ts` est partagé : ajoute tes entrées en fin de section de
module, ne déplace rien.

## Lot A — contrôles plus profonds (`packages/modules/*/src`)

Pour chaque famille, cherche d'abord les **faux verdicts** de l'existant (un PASS que la page
ne mérite pas, un FAIL sur une page correcte), puis ajoute ce qui manque. Un contrôle
non mesurable rend `SKIPPED` avec sa raison, jamais `PASS`.

1. `fail` : qualité réelle de la CSP (`unsafe-inline`, joker, `object-src`, `base-uri`),
   HSTS trop court, scripts tiers sans `integrity`.
2. `clean` : champs sans étiquette, ordre des titres, boutons sans nom, `lang` qui ne
   correspond pas au texte.
3. `world` : `hreflang` sans retour ni `x-default`, devise sans code, date ambiguë.
4. `exit` : liens de contact, de suppression de compte, d'export ; flux RSS/JSON réel.
5. `flow` : prix visible avant paiement, conditions et remboursement accessibles.

## Lot B — rapports

Un test par format d'export (PDF, JSON, Markdown, SARIF si présent) qui vérifie que le
rapport nomme ce qui n'a **pas** été testé, à côté des constats.

## Preuve attendue

Pour chaque contrôle : un test rouge sans le code, vert avec ; un cas PASS, un cas FAIL ou
WARN, un cas SKIPPED. Aucune assertion affaiblie, aucun fixture modifié.
`pnpm exec vitest run packages` en entier, puis `to-claude/REPORT-moteurs-profondeur.md`
avec le tableau d'`AGENTS.md`. Petits commits sur `buffy/moteurs`, pas de push : je relis
et j'intègre.

## À reporter aussi

Ta reprise de webhook (T1) et ta photo de page (tranche 1) ne sont que dans `master` non
commité. J'intègre la photo dans mon lot. Pose la reprise de webhook en premier commit sur
`buffy/moteurs`, avec ses deux fichiers de test.

# T1 — Reprise d'un webhook de paiement en échec : LIVRÉ

Date : 2026-12-14. Agent : Buffy.

## Ce qui change

- `packages/billing/src/store.ts` : `insertWebhook` devient `claimWebhook`. Un doublon
  renvoie toujours `false`, sauf si la ligne est `FAILED_RETRYABLE` : elle repasse
  `RECEIVED` dans la même opération, avec `processedAt` et `error` remis à zéro.
- `packages/billing/src/webhooks.ts` : l'ingestion appelle `claimWebhook`.
- `apps/api/src/store/billing-store.ts` : `UPDATE … WHERE processing_state =
  'FAILED_RETRYABLE'` conditionnel, puis `INSERT OR IGNORE`. Une seule ligne peut être
  reprise, même en double livraison simultanée.

`PROCESSED` et `REJECTED` restent des doublons : rien n'est rejoué.

## Preuve

Test rouge sans le correctif, puis vert avec (correctif retiré puis remis, à la main) :

```
pnpm exec vitest run packages/billing/test/webhook-retry.test.ts
  sans correctif : 2 failed | 2 passed
  avec correctif : 4 passed

pnpm exec vitest run apps/api/test/webhook-retry.test.ts
  sans correctif : 2 failed
  avec correctif : 2 passed

pnpm exec vitest run packages/billing/test/webhook-retry.test.ts \
  apps/api/test/webhook-retry.test.ts packages/billing/test/billing.test.ts
  → 37 passed (31 tests existants de billing toujours verts)
```

| Fonction                         | Code présent | Test exécuté | Test réussi | Parcours vérifié                      | Production vérifiée |
| -------------------------------- | ------------ | ------------ | ----------- | ------------------------------------- | ------------------- |
| Reprise webhook FAILED_RETRYABLE | oui          | oui          | oui         | NON VÉRIFIÉ (pas de fournisseur réel) | NON VÉRIFIÉ         |

## Limites nommées

- Un événement resté `RECEIVED` après un crash du processus n'est pas repris : seul
  `FAILED_RETRYABLE` l'est. `ReconciliationService` n'est toujours appelé nulle part.
- Le `500` de `routes/webhooks.ts` n'est pas rejoué dans le test ; c'est la même
  exception que celle provoquée dans le `finalize` du test.

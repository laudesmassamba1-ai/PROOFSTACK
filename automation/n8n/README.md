# n8n — payment automation

n8n receives **verified** PROOFCORE payment webhook outcomes. It is an observer, not
a payment authority: the API commits the subscription first, and n8n only receives the
result. A failed n8n call never changes a payment.

## Local start

```bash
docker compose -f automation/n8n/docker-compose.yml up -d
docker exec proofcore-n8n n8n import:workflow \
  --input=/workflows/proofcore-payments.workflow.json
docker exec proofcore-n8n n8n update:workflow \
  --id=proofcore-payments --active=true
```

Open <http://localhost:5678>. The webhook path is
`/webhook/proofcore-payments`.

## Connect the API

Set both variables on the API runtime:

```bash
N8N_WEBHOOK_URL=https://<public-n8n-host>/webhook/proofcore-payments
N8N_WEBHOOK_SECRET=<same-secret-as-PROOFCORE_WEBHOOK_SECRET>
```

`N8N_WEBHOOK_SECRET` signs `timestamp.body` as
`x-proofcore-signature: sha256=<hex>`. The workflow rejects stale timestamps
(>300 seconds), bad signatures and events other than `payment.webhook.processed`.

A Worker cannot reach `localhost`. The repository includes a webhook-only facade so a
Cloudflare Quick Tunnel never exposes the n8n editor:

```bash
# 1. Start the loopback-only facade (n8n stays on 127.0.0.1:5678).
node automation/n8n/webhook-proxy.mjs

# 2. In another shell, expose only the facade.
cloudflared tunnel --url http://127.0.0.1:5681 --no-autoupdate
```

The tunnel prints a temporary `https://<name>.trycloudflare.com` URL. Use
`<url>/webhook/proofcore-payments` as `N8N_WEBHOOK_URL`. A Quick Tunnel URL changes
when the tunnel restarts; for a durable production hostname, use a named tunnel with
a domain or a hosted n8n instance. Without `N8N_WEBHOOK_URL`, the API ignores n8n and
payments continue normally.

## Slack notification

The **Notify Slack** node runs after signature verification and posts a short payment
summary. Set `SLACK_WEBHOOK_URL` on the n8n container to an Incoming Webhook URL:

````bash
SLACK_WEBHOOK_URL=https://hooks.slack.com/services/...```

Without it the workflow still responds `200` and reports `notification: "skipped"`;
the payment is never affected by Slack availability.

## Add notification nodes

Extend the workflow after **Verify signature** with the channels you actually have
(Slack, Telegram, email or an internal HTTP endpoint). Do not move payment verification
or entitlement changes into n8n.
````

## Morning site monitor

`proofcore-site-monitor.workflow.json` runs at 06:00 UTC and checks what a crawler can
actually obtain from the live site: `sitemap.xml` declared pages, `robots.txt`, one
HTTP 200 per indexed page, the canonical and the structured data **served in the HTML**,
and the public API. It returns `{ ok, problems, warnings }`.

Import it inactive first, run it by hand once, then activate:

```bash
docker exec proofcore-n8n n8n import:workflow \
  --input=/workflows/proofcore-site-monitor.workflow.json
docker exec proofcore-n8n n8n execute --id=proofcore-site-monitor
```

The distinction the monitor is built on:

- **checked here** — what arrives without JavaScript: status codes, sitemap, robots,
  the canonical each page serves, the JSON-LD block, the API. These are the things a
  link preview, an RSS reader or a crawler without a JS engine sees, and the prerender
  (`apps/web/scripts/prerender.js`) writes them into every page's HTML.
- **not checked here** — the per-page `<title>` and the metadata a browser applies at
  runtime. A raw `fetch` of any route returns the same document, so asserting on it
  would raise seventeen false alarms every morning. `tests/e2e/seo.spec.ts` checks those
  in a real browser, which is the only place they exist as distinct values.

A monitor that cries wolf is a monitor nobody reads: anything the server cannot observe
from outside stays out of it.

## Signing secret

The payment workflow signs with `signature`. Two traps, both found on the live server:

1. The API sends `x-proofcore-signature: sha256=<hex>` over `timestamp.body`; the n8n
   credential arrives hex-decoded, so comparing it raw to the header can never match.
2. The Code node sandbox has **no** `require` and **no** `process`. The original node used
   `require('crypto')`, so every payment failed before verifying anything — and n8n
   answered `200` with an empty body, which looks exactly like success.

The node now carries its own SHA-256/HMAC, pinned against `node:crypto` by
`apps/api/test/n8n-hmac.test.ts` (including the 55/56/63/64-byte padding edges). A rejected
signature answers `401 {"error":"invalid_signature","reason":…}` instead of `200` with no
body, so a caller can tell a refusal from an acceptance.

## Webhook only

n8n listens on `127.0.0.1:5678`; nginx publishes `POST /hooks/n8n/webhook/*` and nothing
else (the editor and the REST API stay unreachable from outside). Each workflow verifies
its own signature: the narrow door, the lock in the workflow.

To run a workflow by hand, use its `…manual.workflow.json` companion: `n8n execute` cannot
start a workflow from a Code node.

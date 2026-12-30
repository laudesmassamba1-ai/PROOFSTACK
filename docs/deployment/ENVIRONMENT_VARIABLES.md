# Environment variables

## Operations console

`ADMIN_EMAILS` is a comma-separated allowlist of account emails allowed to read
`/api/v1/admin/overview` and the `/app/admin` page. An empty value disables the console
(503 `admin_not_configured`); there is no "first user becomes admin" fallback. On the
Worker it is stored as a secret so the repository does not publish the operator's
address; locally it is an environment variable:

```bash
wrangler secret put ADMIN_EMAILS     # production
ADMIN_EMAILS="you@example.com" pnpm api:dev
```

The console is read-only: users, workspaces, subscriptions, payments, runs and webhook
delivery. It never selects password hashes or session tokens.

## Current deployment

- Web: `https://proofcore.online`; `vercel.json` proxies `/api/*`, `/v1/*`
  and `/health` to the API, so `VITE_API_URL` is built as `/` (empty base URL) and the
  session cookie remains same-origin.
- API: `https://proofcore-api.laudesmassamba1.workers.dev`; `WEB_ORIGIN` and
  `API_ORIGIN` are set in `apps/api/wrangler.toml` for that pair of hosts.
- D1: database `proofcore`; `wrangler d1 migrations apply proofcore --remote`. Holds identity,
  billing, runs and audits.
- Neon: project `proofcore` (`lively-queen-66947281`, `aws-us-east-2`), schema
  `apps/api/neon/schema.sql`, installed as the `NEON_DATABASE_URL` Worker secret (pooled
  endpoint). Holds imported project files and AI code audits only. `GET /health` reports
  `knowledge: ok | not_configured | unreachable` from a real round trip, so a deployment
  missing this URL is visible instead of looking healthy.

No secret is ever committed. `.dev.vars.example` files list names with empty values;
real values live in the host's secret store (Worker secrets) or a local, ignored file.

## API (`apps/api`)

| Variable                                   | Required     | Purpose                                                                                                                                                                                                                                          |
| ------------------------------------------ | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `WEB_ORIGIN`                               | production   | Public origin of the web app. Cookies are issued against it, CORS allows only it, and cross-origin writes are rejected. Default `http://localhost:5173`.                                                                                         |
| `API_ORIGIN`                               | recommended  | Public origin of the API, used for documentation and callbacks. Default `http://localhost:8787`.                                                                                                                                                 |
| `OAUTH_CALLBACK_ORIGIN`                    | with OAuth   | Host that receives the Google / GitHub callback. In production, the web origin that proxies `/api/*`. Default `API_ORIGIN`.                                                                                                                      |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | optional     | Google sign-in. The button is hidden unless both are set. Callback path `/api/auth/oauth/google/callback`.                                                                                                                                       |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | optional     | GitHub sign-in. Same rule. Callback path `/api/auth/oauth/github/callback`.                                                                                                                                                                      |
| `OAUTH_RATE_LIMIT`, `OAUTH_RATE_WINDOW_MS` | optional     | OAuth starts and callbacks allowed per address and window. Default 30 per 5 minutes.                                                                                                                                                             |
| `NODE_ENV`                                 | production   | `production` forces `Secure` cookies.                                                                                                                                                                                                            |
| `PORT`, `HOST`                             | local only   | Node dev server bind. Default `8787`, `127.0.0.1`.                                                                                                                                                                                               |
| `DATA_PATH`                                | local only   | SQLite file for the Node dev server. Default `.proofcore/api.db` (git-ignored).                                                                                                                                                                  |
| `SASPAY_API_KEY`                           | optional     | `sk_test_…` in development, `sk_live_…` in production. Without it the API uses the sandbox provider.                                                                                                                                             |
| `SASPAY_WEBHOOK_SECRET`                    | optional     | Signing secret shown once when the webhook is created in the SasPay dashboard. Required together with the key.                                                                                                                                   |
| `SASPAY_BASE_URL`                          | optional     | Leave empty: the sandbox URL is used for `sk_test_` keys and the live URL otherwise. The URL decides whether money moves: `api.saspay.me` charges for real, even with an `sk_test_` key.                                                         |
| `SASPAY_FEE_CHARGE_MODE`                   | optional     | `ADD_ON` (payer covers fees) or `DEDUCTED` (fees taken from the net). Default `ADD_ON`.                                                                                                                                                          |
| `PADDLE_API_KEY`                           | Paddle       | Secret API key from Paddle (`pdl_live_apikey_…` in production, `pdl_sdbx_apikey_…` in sandbox). Required together with `PADDLE_WEBHOOK_SECRET` and `PADDLE_ENVIRONMENT`; without all three, Paddle checkout and portal return `503`.             |
| `PADDLE_WEBHOOK_SECRET`                    | Paddle       | Signing secret of the notification destination `https://proofcore.online/api/webhooks/paddle` (shown once in Paddle). Different from the API key.                                                                                                |
| `PADDLE_ENVIRONMENT`                       | Paddle       | `production` or `sandbox`; must match the API key, the webhook destination and the web client token. Never inferred from the key prefix.                                                                                                         |
| `SCAN_ENGINE_ACTIVE`                       | optional     | Scans without a browser read at once by the scan engine. Default `24`.                                                                                                                                                                           |
| `SCAN_BROWSER_SESSIONS`                    | optional     | Browser sessions always offered, unless memory is nearly full. Default `5` in Docker, `3` otherwise.                                                                                                                                             |
| `SCAN_BROWSER_MAX`                         | optional     | Most sessions the engine opens when memory and processor allow it. Default `12` in Docker, three per core otherwise.                                                                                                                             |
| `GITHUB_TOKEN`                             | recommended  | Read-only token for the public release feed (`GET /api/v1/releases/latest`). Anonymous GitHub calls are capped at 60/hour per IP and Workers share egress addresses; a token raises it to 5000/hour. Never sent to the browser.                  |
| `PROOFCORE_HUB_TOKEN`                      | KicHub HQ    | Bearer token for `GET /api/v1/hub/overview`: totals and 30-day series, never a person. Absent means `503 hub_not_configured`.                                                                                                                    |
| `PROOFCORE_ADMIN_TOKEN`                    | KicHub HQ    | Bearer token for `/api/v1/hub/admin/*`: customers, payments, support replies, e-mail journal. At least 32 characters and different from the hub token, otherwise `503`.                                                                          |
| `NEON_DATABASE_URL`                        | optional     | Pooled PostgreSQL URL for imported project files and AI code audits. Without it, those routes return `503 neon_not_configured`; auth, billing and runs stay on D1. Never expose it to the web app.                                               |
| `AI_KEYS_SECRET`                           | AI           | 32-byte secret (hex) used to encrypt provider API keys at rest. Required for `/app/ai` and for AI code audits.                                                                                                                                   |
| `MANAGED_AI_PROVIDER`                      | AI (managed) | Provider id from the registry (`openai`, `anthropic`, `google`, …). With `MANAGED_AI_MODEL` and `MANAGED_AI_API_KEY`, the assistant answers without asking the user for a key. All three are required together; absent means personal keys only. |
| `MANAGED_AI_MODEL`                         | AI (managed) | Chat model used with the managed provider. No default: a guessed model fails on the first question.                                                                                                                                              |
| `MANAGED_AI_API_KEY`                       | AI (managed) | Server-side key for the managed provider. Never returned by an endpoint, never logged.                                                                                                                                                           |
| `MANAGED_AI_BASE_URL`                      | optional     | Overrides the managed provider base URL (self-hosted or OpenAI-compatible gateway).                                                                                                                                                              |
| `MANAGED_AI_CALLS_PER_MONTH`               | optional     | Assistant turns allowed per account per rolling month on the managed key. Default `300`; exceeding it returns `429 managed_ai_quota` with `Retry-After`.                                                                                         |
| `AI_TURN_DEADLINE_MS`                      | optional     | Wall-clock budget for one assistant turn, clamped to 5 000–1 800 000 ms. Default `25000`. Raise it only for a slow self-hosted OpenAI-compatible endpoint.                                                                                       |
| `EMAILJS_SERVICE_ID`                       | optional     | EmailJS service id. All four EmailJS values are required together; EmailJS is preferred over Resend.                                                                                                                                             |
| `EMAILJS_TEMPLATE_ID`                      | optional     | EmailJS template id. The template must bind `to_email`, `subject`, `message`, `html`, `from_name` and `reply_to`.                                                                                                                                |
| `EMAILJS_PUBLIC_KEY`                       | optional     | EmailJS public key (`user_id`). Safe to expose in the vendor dashboard, still kept server-side here.                                                                                                                                             |
| `EMAILJS_PRIVATE_KEY`                      | optional     | EmailJS private key (`accessToken`). Requires “Allow EmailJS API for non-browser applications”. Never sent to the browser.                                                                                                                       |
| `RESEND_API_KEY`                           | optional     | Fallback transactional e-mail through Resend, used only when EmailJS is incomplete. Without either provider, messages are journalled with status `unconfigured`.                                                                                 |
| `MAIL_FROM`                                | optional     | Verified sender for Resend, e.g. `PROOFCORE <no-reply@example.com>`. Required with the key.                                                                                                                                                      |
| `SUPPORT_EMAIL`                            | optional     | Address shown to customers and notified of support requests. Default `support@proofcore.dev`.                                                                                                                                                    |
| `MAIL_MAX_PER_MINUTE`                      | optional     | Messages handed to the mail server per minute (1 to 600, default 30). The rest waits in `email_outbox` and leaves the next minute.                                                                                                               |

On Cloudflare, the database is a binding, not a variable:

```toml
[[d1_databases]]
binding = "DB"
database_name = "proofcore"
database_id = "…"
```

Set secrets with `wrangler secret put SASPAY_API_KEY` and
`wrangler secret put SASPAY_WEBHOOK_SECRET`. Never put them in `wrangler.toml`.

On the VPS (`/opt/proofcore/secrets.env`), also set `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET` and `PADDLE_ENVIRONMENT=production`; `docker-compose.yml` forwards them to the container. Never commit any of these values.

## Web (`apps/web`)

| Variable                   | Required            | Purpose                                                                                                                                                                                                                                           |
| -------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_API_URL`             | production          | API origin, e.g. `https://api.example.com`. Default `http://localhost:8787`. This is compiled into the bundle: it is an address, not a secret.                                                                                                    |
| `VITE_PADDLE_ENVIRONMENT`  | production (Paddle) | `production` or `sandbox`; compiled at build time and must match the API side.                                                                                                                                                                    |
| `VITE_PADDLE_CLIENT_TOKEN` | production (Paddle) | Public client-side token (`live_…` or `test_…`), compiled into the bundle. Never put an API key here. The Docker build receives both values as build args (GitHub repository variables `VITE_PADDLE_ENVIRONMENT` and `VITE_PADDLE_CLIENT_TOKEN`). |

## CLI and CI

| Variable                        | Purpose                                                                                       |
| ------------------------------- | --------------------------------------------------------------------------------------------- |
| `PROOFCORE_PROJECT_TOKEN`       | `psk_…` project token created in the dashboard. Read at call time; never written to a report. |
| `PROOFCORE_WORLD_TOKEN`         | Bearer token for the application under test (WORLD/EXIT targets).                             |
| `PROOFCORE_FLOW_TOKEN`          | Bearer token for the FLOW target.                                                             |
| `PROOFCORE_WEBHOOK_SECRET`      | Secret used to sign webhooks the FLOW harness sends to the app under test.                    |
| `PROOFCORE_API_URL`             | API origin for `login`, `ui` and `status`. Defaults to the live Vercel deployment.            |
| `PROOFCORE_SESSION_COOKIE`      | Full `ps_session=…` cookie for headless/CI use. Treat it as a secret; never commit it.        |
| `PROOFCORE_SESSION_FILE`        | Override the session file path. Defaults to `~/.config/proofcore/session.json` (mode `0600`). |
| `PROOFCORE_CONFIG_HOME`         | Override the config directory used when `XDG_CONFIG_HOME` is not set.                         |
| `vars.VITE_PADDLE_ENVIRONMENT`  | GitHub repository variable passed as a Docker build arg (`production` for the live image).    |
| `vars.VITE_PADDLE_CLIENT_TOKEN` | GitHub repository variable passed as a Docker build arg (public `live_…` client token).       |

`proofcore login` is interactive and stores only the HttpOnly session cookie, with
mode `0600`; the password is never persisted. `proofcore logout` removes it.

## Email delivery

The API prefers EmailJS. It reads all four `EMAILJS_*` values at call time and sends the
rendered text and HTML to `https://api.emailjs.com/api/v1.0/email/send`. The account must
enable "Allow EmailJS API for non-browser applications" and the template must use
`to_email`, `subject`, `message`, `html`, `from_name` and `reply_to`. The private key stays
server-side.

Resend remains a fallback when `RESEND_API_KEY` is set and EmailJS is incomplete. When
neither provider is configured, every message is written to `email_outbox` with status
`unconfigured` and the API reports it instead of pretending the mail was sent. Real
EmailJS delivery was **not** verified in this pass because no account credentials were
provided; the code path and configuration are ready. See
`Docs/guides/ZERO_COST_OPERATIONS.md` for the account and template setup.

## Free-tier notes

Cloudflare's Free plan limits Workers requests/CPU and D1 reads/writes/storage, and
those limits change. The API is designed to keep usage low:

- sessions are touched at most once per hour, not on every request;
- uploads are capped and reports store metadata plus findings, not traces;
- the CLI performs all browser work locally or in CI.

Re-check the current quotas before a public launch and monitor the D1 write volume.

## Outbound e-mail (SMTP)

A self-hosted deployment sends through the operator's own mailbox. When `SMTP_HOST` is
set the API uses it first; otherwise it falls back to EmailJS, then Resend, and finally
journals the message as `unconfigured` in `email_outbox` — never silently dropped.

| Variable      | Example                               | Notes                                           |
| ------------- | ------------------------------------- | ----------------------------------------------- |
| `SMTP_HOST`   | `mail.spacemail.com`                  | Setting it enables the SMTP transport.          |
| `SMTP_PORT`   | `465`                                 | 465 is implicit TLS; 587 uses STARTTLS.         |
| `SMTP_USER`   | `kichub@proofcore.online`             | The authenticated mailbox.                      |
| `SMTP_PASS`   | _(secret)_                            | Never logged, never returned in an error.       |
| `SMTP_SECURE` | `true`                                | Defaults to true when the port is 465.          |
| `SMTP_FROM`   | `PROOFCORE <kichub@proofcore.online>` | Most providers require it to match `SMTP_USER`. |
| `SMTP_HELO`   | `proofcore.online`                    | Some servers reject a bare IP.                  |
| `MAIL_FROM`   | `PROOFCORE <kichub@proofcore.online>` | Fallback sender for the EmailJS/Resend paths.   |

A plaintext session to a remote host is refused: use 465 or 587. The certificate is
verified. On a relay bound to loopback, plaintext is allowed because there is no network
to protect.

**Verification.** After deploying, trigger a password reset and check the outbox:

```bash
ssh root@<vps> 'docker exec proofcore-app node -e "
  const {DatabaseSync}=require("node:sqlite");
  const db=new DatabaseSync("/data/proofcore.sqlite3");
  console.log(db.prepare("select status, provider, error from email_outbox order by created_at desc limit 5").all());
"'
```

A row with `status=sent` and `provider=smtp` is the only proof the mail left the server.

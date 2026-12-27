import { hmacSha256Hex, uuid } from "@proofcore/core";
import { nullableStr, num, type Row, str } from "./db/types.js";
import type { Services } from "./http/services.js";

/**
 * Outbound workspace webhooks.
 *
 * A workspace registers its own endpoint (a Slack relay, its own n8n, a CI
 * trigger) and PROOFCORE delivers signed events after the local commit. Same
 * authority rules as the ops n8n bridge: the event is sent only after the
 * database holds the truth, a delivery failure changes nothing, and every
 * message is signed HMAC-SHA256 over `${timestamp}.${body}` in
 * `x-proofcore-signature` — receivers reject unsigned or stale (> 300 s) calls.
 *
 * The per-endpoint secret is stored server-side because deliveries are signed
 * here; it is shown in plaintext exactly once, at creation. Delivery targets
 * must be https in production; plain http stays possible for local
 * automations (self-hosted n8n, localhost receivers).
 */

export const WEBHOOK_EVENTS = ["run.completed", "findings.failed"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export interface WebhookPayload {
  event: WebhookEvent;
  workspaceId: string;
  occurredAt: string;
  data: Record<string, unknown>;
}

/**
 * Hosts that are never a legitimate webhook receiver, whatever the environment.
 * `metadata.google.internal` / `instance-data` are the two cloud metadata names an
 * attacker tries first; the rest are cluster/service-discovery names that only resolve
 * inside the deployment's own network.
 */
const BLOCKED_HOSTNAMES = new Set([
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
  "kubernetes.default",
  "kubernetes.default.svc",
]);

/** Single-label names and special-use suffixes never belong to a public receiver. */
const BLOCKED_SUFFIXES = [
  ".local",
  ".internal",
  ".localhost",
  ".home.arpa",
  ".localdomain",
  ".svc",
  ".cluster.local",
];

/** Service ports a webhook has no reason to reach. */
const SENSITIVE_PORTS = new Set([
  "22",
  "23",
  "25",
  "53",
  "110",
  "143",
  "389",
  "445",
  "465",
  "587",
  "993",
  "995",
  "1433",
  "1521",
  "2049",
  "2375",
  "2376",
  "3306",
  "3389",
  "5432",
  "5672",
  "6379",
  "6443",
  "8500",
  "9090",
  "9200",
  "11211",
  "27017",
]);

function isPrivateIpv4(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4) return false;
  const numbers = parts.map(Number);
  if (numbers.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b, c] = numbers as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
  if (a === 169 && b === 254) return true; // link-local, cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF protocol / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast and reserved
  return false;
}

function isPrivateIpv6(raw: string): boolean {
  const host = raw.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host.includes(":")) return false;
  if (host === "::" || host === "::1") return true;
  // Any IPv4-mapped address is judged by the IPv4 it embeds; refusing the whole
  // `::ffff:` space is simpler than parsing both dotted and hexadecimal forms.
  if (host.startsWith("::ffff:")) return true;
  if (host.startsWith("64:ff9b:")) return true; // NAT64 translation prefix
  if (host.startsWith("2001:db8")) return true; // documentation
  const first = Number.parseInt(host.split(":")[0] ?? "", 16);
  if (Number.isNaN(first)) return false;
  if ((first & 0xfe00) === 0xfc00) return true; // unique-local fc00::/7
  if ((first & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
  return false;
}

/** Loopback and RFC1918 are reachable only when the deployment itself is local. */
function isLanAddress(host: string): boolean {
  const bare = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (bare === "localhost" || bare === "::1") return true;
  const parts = bare.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return false;
  const [a, b] = parts as [number, number, number, number];
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/**
 * A webhook target the API is willing to deliver to from this deployment.
 *
 * This is the same class of control as the scanner's SSRF guard, and it has to be just
 * as strict: without it, any workspace owner could register `https://169.254.169.254/`
 * and make the API POST run data to the cloud metadata service from inside the
 * deployment's network. The URL parser normalises decimal/octal/hex IPv4 forms, so
 * checking the parsed hostname catches `http://2130706433/` too.
 *
 * Local receivers (n8n on :5678, a test relay on 127.0.0.1) stay possible outside
 * production; link-local, metadata and reserved ranges are refused everywhere.
 */
export function isValidWebhookUrl(value: string, environment: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (url.username || url.password) return false;

  const production = environment === "production";
  if (production && url.protocol !== "https:") return false;

  const host = url.hostname.toLowerCase();
  // A name may end with a dot and still be the same name: "metadata.internal." must not pass.
  const bare = host.replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (!bare) return false;
  if (BLOCKED_HOSTNAMES.has(bare)) return false;
  if (BLOCKED_SUFFIXES.some((suffix) => bare.endsWith(suffix))) return false;
  // A bare label is an intranet name (or a mistake), never a public receiver. The one
  // exception is `localhost`, which is the documented local receiver and stays confined
  // to non-production by the loopback check below.
  const localhost = bare === "localhost";
  if (!localhost && !bare.includes(".") && !bare.includes(":")) return false;

  if (isPrivateIpv6(host)) {
    if (!isLanAddress(bare) || production) return false;
  } else if (isPrivateIpv4(bare) && (production || !isLanAddress(bare))) {
    return false;
  }

  if (production && url.port) {
    const port = Number(url.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
    if (SENSITIVE_PORTS.has(String(port))) return false;
    if (port < 1024 && port !== 80 && port !== 443) return false;
  }
  return true;
}

/** Minutes before each new try: six tries over about a day and a half. */
export const WEBHOOK_RETRY_MINUTES = [1, 5, 30, 240, 1440] as const;
const ATTEMPT_TIMEOUT_MS = 8_000;
const LOCK_MS = 60_000;

type Delivering = Pick<Services, "db" | "store" | "config" | "clock">;

export interface WebhookDelivery {
  id: string;
  event: string;
  status: string;
  attempts: number;
  httpStatus: number | null;
  error: string | null;
  createdAt: string;
  deliveredAt: string | null;
  nextAttemptAt: string | null;
}

/**
 * Write the event down for every endpoint that asked for it, then try each one at once.
 *
 * The row comes first: a receiver that is down, or a process that stops, loses nothing. The
 * delivery id is inside the signed body, so a receiver can ignore one it already handled.
 */
export async function deliverWorkspaceEvent(
  services: Delivering,
  payload: WebhookPayload
): Promise<void> {
  const webhooks = await services.store.listWorkspaceWebhooks(payload.workspaceId);
  const matching = webhooks.filter((webhook) => webhook.events.includes(payload.event));
  const ids = await Promise.all(matching.map((webhook) => enqueue(services, webhook.id, payload)));
  await Promise.all(ids.map((id) => attemptDelivery(services, id)));
}

/** A signed test event to one endpoint, whatever it subscribed to. */
export async function sendTestDelivery(
  services: Delivering,
  webhook: { id: string; workspaceId: string }
): Promise<WebhookDelivery | null> {
  const id = await enqueue(services, webhook.id, {
    event: "webhook.test",
    workspaceId: webhook.workspaceId,
    occurredAt: services.clock().toISOString(),
    data: {},
  });
  await attemptDelivery(services, id);
  return findDelivery(services, webhook.id, id);
}

async function enqueue(
  services: Delivering,
  webhookId: string,
  payload: Omit<WebhookPayload, "event"> & { event: WebhookEvent | "webhook.test" }
): Promise<string> {
  const id = `whd_${uuid().replaceAll("-", "").slice(0, 20)}`;
  const now = services.clock().toISOString();
  await services.db
    .prepare(
      `INSERT INTO webhook_deliveries
         (id, webhook_id, workspace_id, event, body, status, next_attempt_at, created_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`
    )
    .bind(
      id,
      webhookId,
      payload.workspaceId,
      payload.event,
      JSON.stringify({ id, ...payload }),
      now,
      now
    )
    .run();
  return id;
}

async function attemptDelivery(services: Delivering, id: string): Promise<boolean> {
  const { db, store, config, clock } = services;
  const now = clock();
  const row = await db
    .prepare(
      `UPDATE webhook_deliveries
          SET status = 'sending', attempts = attempts + 1, next_attempt_at = NULL, locked_until = ?
        WHERE id = ? AND status IN ('pending', 'failed') AND next_attempt_at <= ?
        RETURNING *`
    )
    .bind(new Date(now.getTime() + LOCK_MS).toISOString(), id, now.toISOString())
    .first<Row>();
  if (!row) return false;

  const webhookId = str(row, "webhook_id");
  const webhook = (await store.listWorkspaceWebhooks(str(row, "workspace_id"))).find(
    (entry) => entry.id === webhookId
  );
  const done = async (httpStatus: number | null, error: string | null, retry: boolean) => {
    const minutes = retry ? WEBHOOK_RETRY_MINUTES[num(row, "attempts") - 1] : undefined;
    const next =
      minutes === undefined ? null : new Date(clock().getTime() + minutes * 60_000).toISOString();
    await db
      .prepare(
        `UPDATE webhook_deliveries
            SET status = ?, http_status = ?, error = ?, next_attempt_at = ?, locked_until = NULL,
                delivered_at = ?
          WHERE id = ?`
      )
      .bind(
        error === null ? "delivered" : "failed",
        httpStatus,
        error,
        next,
        error === null ? clock().toISOString() : null,
        id
      )
      .run();
    await store.markWebhookDelivery(webhookId, httpStatus, error);
    return error === null;
  };

  if (!webhook) return done(null, "the endpoint no longer exists", false);
  // Re-validate at delivery time, not only at registration: a stored row can
  // predate a policy change, or the deployment's environment can differ from the
  // one that accepted it. A URL that is no longer acceptable fails visibly. A name that
  // resolves to a private address is refused by the process's own connector (server.ts).
  if (!isValidWebhookUrl(webhook.url, config.environment)) {
    return done(null, "blocked: the target is not a public webhook endpoint", false);
  }

  const body = str(row, "body");
  // Signed again at each try: receivers refuse a timestamp older than 300 seconds.
  const timestamp = Math.floor(now.getTime() / 1000).toString();
  const signature = await hmacSha256Hex(webhook.secret, `${timestamp}.${body}`);
  try {
    const response = await fetch(webhook.url, {
      method: "POST",
      // A redirect is a second request to a host nobody validated. Receivers
      // that answer 3xx get a visible delivery failure instead.
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        "user-agent": "PROOFCORE-Webhooks/1",
        "x-proofcore-timestamp": timestamp,
        "x-proofcore-signature": `sha256=${signature}`,
        "x-proofcore-event": str(row, "event"),
        "x-proofcore-delivery": id,
      },
      body,
      signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
    });
    await response.body?.cancel().catch(() => undefined);
    if (response.ok) return done(response.status, null, false);
    const redirected = response.status >= 300 && response.status < 400;
    return done(
      response.status,
      `HTTP ${response.status}${redirected ? " (redirects are not followed)" : ""}`,
      // 410 means "stop". A redirect will not fix itself either.
      !redirected && response.status !== 410
    );
  } catch (error) {
    return done(
      null,
      error instanceof Error ? error.message.slice(0, 200) : "delivery failed",
      true
    );
  }
}

/** Try every delivery whose time has come. Returns how many were accepted. */
export async function drainWebhooks(services: Delivering, limit = 50): Promise<number> {
  const now = services.clock().toISOString();
  // A process that stopped in the middle: the receiver can tell a repeat by its id.
  await services.db
    .prepare(
      `UPDATE webhook_deliveries SET status = 'failed', locked_until = NULL, next_attempt_at = ?
        WHERE status = 'sending' AND locked_until <= ?`
    )
    .bind(now, now)
    .run();
  const due = await services.db
    .prepare(
      `SELECT id FROM webhook_deliveries
        WHERE next_attempt_at <= ? AND status IN ('pending', 'failed')
        ORDER BY next_attempt_at LIMIT ?`
    )
    .bind(now, limit)
    .all<{ id: string }>();
  let delivered = 0;
  // Eight at a time: one slow receiver must not hold the others back for minutes.
  for (let index = 0; index < due.length; index += 8) {
    const results = await Promise.all(
      due.slice(index, index + 8).map(({ id }) => attemptDelivery(services, id))
    );
    delivered += results.filter(Boolean).length;
  }
  return delivered;
}

export async function listDeliveries(
  services: Pick<Services, "db">,
  webhookId: string,
  limit = 50
): Promise<WebhookDelivery[]> {
  const rows = await services.db
    .prepare(
      "SELECT * FROM webhook_deliveries WHERE webhook_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?"
    )
    .bind(webhookId, limit)
    .all<Row>();
  return rows.map(mapDelivery);
}

async function findDelivery(
  services: Pick<Services, "db">,
  webhookId: string,
  id: string
): Promise<WebhookDelivery | null> {
  const row = await services.db
    .prepare("SELECT * FROM webhook_deliveries WHERE id = ? AND webhook_id = ?")
    .bind(id, webhookId)
    .first<Row>();
  return row ? mapDelivery(row) : null;
}

/** Send a failed delivery again, now. Null when there is no such failure. */
export async function retryDelivery(
  services: Delivering,
  webhookId: string,
  id: string
): Promise<WebhookDelivery | null> {
  const row = await services.db
    .prepare(
      `UPDATE webhook_deliveries SET status = 'pending', attempts = 0, next_attempt_at = ?
        WHERE id = ? AND webhook_id = ? AND status = 'failed' RETURNING id`
    )
    .bind(services.clock().toISOString(), id, webhookId)
    .first<{ id: string }>();
  if (!row) return null;
  await attemptDelivery(services, id);
  return findDelivery(services, webhookId, id);
}

function mapDelivery(row: Row): WebhookDelivery {
  const httpStatus = row.http_status;
  return {
    id: str(row, "id"),
    event: str(row, "event"),
    status: str(row, "status"),
    attempts: num(row, "attempts"),
    httpStatus: typeof httpStatus === "number" ? httpStatus : null,
    error: nullableStr(row, "error"),
    createdAt: str(row, "created_at"),
    deliveredAt: nullableStr(row, "delivered_at"),
    nextAttemptAt: nullableStr(row, "next_attempt_at"),
  };
}

/**
 * Paddle webhook source allowlist.
 *
 * Paddle publishes the addresses it sends webhooks from at /ips. The list changes, so
 * it is fetched at runtime and cached briefly — never written into the repository. In
 * production a delivery from an address outside the list (or with no address at all)
 * is refused; if the list cannot be fetched the route fails closed with a 5xx so Paddle
 * retries instead of the event being silently accepted or dropped.
 */

const IPS_TTL_MS = 5 * 60 * 1000;
const IPS_TIMEOUT_MS = 5000;

const ENDPOINTS: Record<"sandbox" | "production", string> = {
  production: "https://api.paddle.com/ips",
  sandbox: "https://sandbox-api.paddle.com/ips",
};

interface CacheEntry {
  cidrs: readonly string[];
  fetchedAt: number;
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<readonly string[]>>();

function parseIpv4(ip: string): number | null {
  const parts = ip.trim().split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    value = (value * 256 + octet) >>> 0;
  }
  return value;
}

export function ipv4InCidr(ip: string, cidr: string): boolean {
  const [network, prefixRaw] = cidr.split("/");
  const address = parseIpv4(ip);
  const base = parseIpv4(network ?? "");
  if (address === null || base === null) return false;
  const prefix = prefixRaw === undefined ? 32 : Number(prefixRaw);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
  if (prefix === 0) return true;
  const mask = prefix === 32 ? 0xffffffff : (0xffffffff << (32 - prefix)) >>> 0;
  return (address & mask) === (base & mask);
}

export function isPaddleSource(ip: string, cidrs: readonly string[]): boolean {
  return cidrs.some((cidr) => ipv4InCidr(ip, cidr));
}

/** The caller's address as reported by the edge or reverse proxy in front of the API. */
export function clientIpFromHeaders(headers: {
  get(name: string): string | null | undefined;
}): string | null {
  for (const name of ["cf-connecting-ip", "true-client-ip", "x-real-ip"]) {
    const raw = headers.get(name)?.trim();
    if (raw) return raw;
  }
  const forwarded = headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  return first ? first : null;
}

export async function fetchPaddleIps(
  environment: "sandbox" | "production"
): Promise<readonly string[]> {
  const endpoint = ENDPOINTS[environment];
  const cached = cache.get(endpoint);
  if (cached && Date.now() - cached.fetchedAt < IPS_TTL_MS) return cached.cidrs;

  const pending = inflight.get(endpoint);
  if (pending) return pending;

  const request = (async () => {
    const response = await fetch(endpoint, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(IPS_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Paddle IP list answered ${response.status}`);
    const body = (await response.json()) as { data?: { ipv4_cidrs?: unknown } };
    const list = body.data?.ipv4_cidrs;
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error("Paddle IP list is empty or malformed");
    }
    const cidrs = list.filter(
      (entry): entry is string =>
        typeof entry === "string" && /^\d{1,3}(\.\d{1,3}){3}\/\d{1,2}$/.test(entry)
    );
    if (cidrs.length === 0) throw new Error("Paddle IP list has no IPv4 CIDR");
    cache.set(endpoint, { cidrs, fetchedAt: Date.now() });
    return cidrs;
  })();

  inflight.set(endpoint, request);
  try {
    return await request;
  } finally {
    inflight.delete(endpoint);
  }
}

/** Test seam: forget the cached list so a test starts from a clean state. */
export function clearPaddleIpCache(): void {
  cache.clear();
  inflight.clear();
}

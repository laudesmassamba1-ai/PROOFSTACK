import { HttpError } from "./errors.js";

/**
 * Hosts whose owner asked not to be analysed: `BLOCKED_SCAN_HOSTS`, comma separated,
 * subdomains included. Read at call time, so adding a host needs no code change, and
 * obeyed for every account.
 */
export function isBlockedHost(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const host = new URL(url).hostname.toLowerCase();
  return (process.env.BLOCKED_SCAN_HOSTS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
    .some((blocked) => host === blocked || host.endsWith(`.${blocked}`));
}

export function refuseBlockedHost(url: string): void {
  if (isBlockedHost(url)) {
    throw new HttpError(403, "site_opted_out", "The owner of this site asked not to be analysed.");
  }
}

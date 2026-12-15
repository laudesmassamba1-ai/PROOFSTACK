import { type PublicFinding, sortFindings, verdictOf } from "./publicScan.js";

export interface SitePage {
  url: string;
  status: number;
  measured: boolean;
  /** Absent when the site was read in one pass: then nobody knows who a page is open to. */
  access?: "public" | "member";
  error?: string | null;
  title?: string | null;
  findings?: PublicFinding[];
}

const isWrong = (item: PublicFinding) => ["fail", "warn"].includes(verdictOf(item));
const keyOf = (item: PublicFinding) => `${item.module}:${item.id}:${item.status}:${item.observed}`;

/**
 * Splits what every checked page shares from what is particular to one. A missing header on
 * forty pages is one thing to fix, and repeating it forty times hides the fortieth page's own
 * problem.
 */
export function splitShared(pages: SitePage[]): {
  shared: PublicFinding[];
  own: Map<string, PublicFinding[]>;
} {
  const measured = pages.filter((page) => page.measured);
  const wrong = new Map(measured.map((page) => [page.url, (page.findings ?? []).filter(isWrong)]));
  const seen = new Map<string, number>();
  for (const items of wrong.values()) {
    for (const key of new Set(items.map(keyOf))) seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const everywhere = (item: PublicFinding) =>
    measured.length > 1 && seen.get(keyOf(item)) === measured.length;
  return {
    shared: sortFindings((wrong.get(measured[0]?.url ?? "") ?? []).filter(everywhere)),
    own: new Map(
      [...wrong].map(([url, items]) => [url, sortFindings(items.filter((i) => !everywhere(i)))])
    ),
  };
}

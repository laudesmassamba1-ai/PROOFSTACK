import type { Verdict } from "../components/v2/StatusMark.js";
import { apiFetch, postJson } from "./api.js";

export interface PublicFinding {
  module: string;
  id: string;
  status: "PASS" | "WARN" | "FAIL" | "SKIPPED";
  observed: string;
}

export interface PublicScanReport {
  scan: {
    url: string;
    finalUrl: string;
    status: number;
    bytes: number;
    durationMs: number;
    scannedAt: string;
    title: string | null;
    clientRendered: boolean;
    findings: PublicFinding[];
  };
  preview: {
    shownCount: number;
    totalCount: number;
    locked: Array<{ module: string; id: string }>;
  };
  remaining: number;
}

export interface ControlCopy {
  id: string;
  module: string;
  title: string;
  consequence: string;
  fix: string;
}

export type ControlIndex = Map<string, ControlCopy>;

export function runPublicScan(url: string): Promise<PublicScanReport> {
  return postJson<PublicScanReport>("/api/public/scan", { url }, 45_000);
}

export async function loadControls(locale: "fr" | "en"): Promise<ControlIndex> {
  const body = await apiFetch<{ items: ControlCopy[] }>(`/api/v1/controls?locale=${locale}`);
  return new Map(body.items.map((item) => [`${item.module}:${item.id}`, item]));
}

/** A check that says it did not look was not answered, whatever status carried it here. */
const UNANSWERED =
  /client-rendered shell|requires a browser|^image URLs were not probed|^not probed|not sent: no ownership proof$|^light scan:/;

/**
 * The verdict a person reads.
 *
 * A check that needed a browser was not answered, whatever status carried it here: it is
 * "not tested", and it must not count as a warning about the site.
 */
export function verdictOf(finding: Pick<PublicFinding, "status" | "observed">): Verdict {
  if (finding.status === "SKIPPED" || UNANSWERED.test(finding.observed)) return "untested";
  return finding.status === "FAIL" ? "fail" : finding.status === "WARN" ? "warn" : "pass";
}

const ORDER: Record<Verdict, number> = { fail: 0, warn: 1, untested: 2, pass: 3 };

export function sortFindings(findings: PublicFinding[]): PublicFinding[] {
  return [...findings].sort((a, b) => ORDER[verdictOf(a)] - ORDER[verdictOf(b)]);
}

export function countVerdicts(findings: PublicFinding[]): Record<Verdict, number> {
  const counts: Record<Verdict, number> = { pass: 0, warn: 0, fail: 0, untested: 0 };
  for (const finding of findings) counts[verdictOf(finding)] += 1;
  return counts;
}

export { observedText } from "./observed.js";

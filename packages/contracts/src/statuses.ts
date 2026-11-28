import { z } from "zod";

/**
 * Shared vocabularies. These enums are the contract between the CLI (which runs
 * tests), the API (which stores results and enforces entitlements) and the web
 * app (which displays them). Adding a status here is the only sanctioned way to
 * add one anywhere else.
 */

export const TEST_STATUSES = [
  "PENDING",
  "RUNNING",
  "PASSED",
  "FAILED",
  "WARNING",
  "SKIPPED",
  "ERROR",
  /**
   * The check could not be attempted because a prerequisite was missing: no network, no
   * browser, no credentials. The product was not proven wrong, and it was not proven
   * right either. A run containing a BLOCKED case can never be reported as a pass.
   */
  "BLOCKED",
  /**
   * The question does not apply to this product. It is an answer, not a failure: a
   * print stylesheet on an API, a cookie check on a response that sets no cookie.
   * It never counts as a defect and never counts as a verified pass either.
   */
  "NOT_APPLICABLE",
  /**
   * The check applies but the product declared nothing to check: no export format, no
   * locale profile, no payment provider. The fix is configuration, not code.
   */
  "NOT_CONFIGURED",
] as const;
export const testStatusSchema = z.enum(TEST_STATUSES);
export type TestStatus = z.infer<typeof testStatusSchema>;

/**
 * A run is only PASSED when nothing errored and nothing failed. `ERROR` means the
 * check could not be evaluated (harness/network/config), which is deliberately not
 * the same thing as a product defect and must never be shown as a pass.
 */
export const RUN_STATUSES = [
  "PENDING",
  "RUNNING",
  "COMPLETED",
  "PARTIAL",
  "FAILED",
  "ERROR",
  "CANCELLED",
  /**
   * Nothing was verified: every case was skipped because a module had no target.
   *
   * This is deliberately not ERROR (the harness worked fine) and deliberately not
   * COMPLETED (nothing was proven). A fresh project lands here on its first run, and
   * the CLI exits non-zero so CI cannot mistake "not wired up" for "passing".
   */
  "NOTHING_VERIFIED",
] as const;
export const runStatusSchema = z.enum(RUN_STATUSES);
export type RunStatus = z.infer<typeof runStatusSchema>;

export const SEVERITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"] as const;
export const severitySchema = z.enum(SEVERITIES);
export type Severity = z.infer<typeof severitySchema>;

/**
 * Every module id the data model accepts.
 *
 * WORLD, FLOW and EXIT are engine modules: they run fixture/transaction/export cases
 * from a config. FAIL and CLEAN are **audits**: they drive real HTTP checks against a
 * deployed URL and produce findings with scores. They share the run/ finding/report
 * pipeline (so history, insights, webhooks and the module pages all work), but they are
 * launched by `proofcore audit`, not by `proofcore test`.
 */
export const ENGINE_MODULE_IDS = ["world", "flow", "exit"] as const;
export const AUDIT_MODULE_IDS = ["fail", "clean", "offense"] as const;
export const MODULE_IDS = [...ENGINE_MODULE_IDS, ...AUDIT_MODULE_IDS] as const;
export const moduleIdSchema = z.enum(MODULE_IDS);
export type ModuleId = z.infer<typeof moduleIdSchema>;

/**
 * String-keyed variant for use as a `z.record` key: zod types enum-keyed records as
 * total maps, which would force every plan to restate every entitlement. Keys are
 * still validated at runtime, so a typo fails loudly instead of becoming a silent
 * unlimited grant.
 */
export const moduleIdStringSchema = z
  .string()
  .refine((value) => (MODULE_IDS as readonly string[]).includes(value), {
    message: `expected one of ${MODULE_IDS.join(", ")}`,
  });

export const MODULE_LABELS: Record<ModuleId, { name: string; question: string }> = {
  world: {
    name: "WORLD",
    question: "Can users from different countries use the software correctly?",
  },
  flow: {
    name: "FLOW",
    question: "Can users successfully complete the critical operations?",
  },
  exit: {
    name: "EXIT",
    question: "Can users retrieve their information without losing it?",
  },
  fail: {
    name: "FAIL",
    question: "Where does the deployed app leak or break under real HTTP conditions?",
  },
  clean: {
    name: "CLEAN",
    question: "Is the deployed interface structurally sound and accessible?",
  },
  offense: {
    name: "OFFENSE",
    question: "What does the deployed site expose to an attacker?",
  },
};

/** Terminal statuses: a check in one of these will not change without a new run. */
export const TERMINAL_TEST_STATUSES: readonly TestStatus[] = [
  "PASSED",
  "FAILED",
  "WARNING",
  "SKIPPED",
  "ERROR",
  "BLOCKED",
  "NOT_APPLICABLE",
  "NOT_CONFIGURED",
];

export function isTerminalStatus(status: TestStatus): boolean {
  return TERMINAL_TEST_STATUSES.includes(status);
}

export function aggregateStatus(statuses: readonly TestStatus[]): RunStatus {
  if (statuses.length === 0) return "ERROR";
  const active = statuses.filter((s) => !isTerminalStatus(s));
  if (active.some((s) => s === "RUNNING")) return "RUNNING";
  if (statuses.includes("ERROR")) return "ERROR";
  if (statuses.includes("FAILED")) return "FAILED";
  // Only a case that was actually judged answered the question. Skipped, blocked,
  // not-applicable and not-configured cases describe the *setup*, not the product, so a
  // run made only of those verified nothing — the same rule that already applied to a run
  // made only of skips, now stated once instead of case by case.
  const answered = statuses.filter((s) => s === "PASSED" || s === "FAILED" || s === "WARNING");
  if (answered.length === 0) return "NOTHING_VERIFIED";
  // Something was judged, but part of the question was left unasked: PARTIAL, never
  // COMPLETED, so nobody reads the run as fully verified.
  if (
    statuses.includes("WARNING") ||
    statuses.includes("BLOCKED") ||
    statuses.includes("NOT_CONFIGURED")
  ) {
    return "PARTIAL";
  }
  return "COMPLETED";
}

export const ENVIRONMENT_KINDS = ["local", "staging", "production", "ci", "demo"] as const;
export const environmentKindSchema = z.enum(ENVIRONMENT_KINDS);
export type EnvironmentKind = z.infer<typeof environmentKindSchema>;

/**
 * Anything that can move money or mutate real data is refused against production
 * unless the operator explicitly opts in. This is a contract-level rule, not a UI
 * convention, so the CLI and the API both enforce it.
 */
export const PRODUCTION_GUARDED_MODES = [
  "live_charge",
  "destructive_export",
  "real_payout",
] as const;
export const productionGuardedModeSchema = z.enum(PRODUCTION_GUARDED_MODES);
export type ProductionGuardedMode = z.infer<typeof productionGuardedModeSchema>;

import {
  controlFor,
  isUnanswered,
  observedText,
  type ScanFinding,
  type ScanModule,
} from "@proofcore/core";
import { visibleWidth, wrapAnsi } from "./hub-ansi.js";
import { bar } from "./hub-motion.js";
import { cliLang, count, tr } from "./lang.js";

/**
 * What a scan says to a person.
 *
 * The old output listed every check under its internal name (`coop`, `FAIL FAIL`) and left
 * the twelve that matter lost among sixty. Here: where the site stands, what to fix with
 * how, what to watch, and nothing about what is fine unless `--verbose` asks for it.
 */
export interface ReportPaint {
  bold: (text: string) => string;
  dim: (text: string) => string;
  accent: (text: string) => string;
  ok: (text: string) => string;
  warn: (text: string) => string;
  error: (text: string) => string;
}

type Finding = Pick<ScanFinding, "module" | "id" | "status" | "observed">;
type Verdict = "fail" | "warn" | "pass" | "untested";

export function familyName(module: ScanModule): string {
  switch (module) {
    case "fail":
      return tr("Sécurité", "Security");
    case "clean":
      return "Interface";
    case "flow":
      return tr("Paiement", "Checkout");
    case "world":
      return tr("Langues", "Languages");
    case "exit":
      return tr("Export", "Data export");
    default:
      return tr("Exposition", "Exposure");
  }
}

function verdictOf(finding: Finding): Verdict {
  if (finding.status === "SKIPPED" || isUnanswered(finding.observed)) return "untested";
  return finding.status === "FAIL" ? "fail" : finding.status === "WARN" ? "warn" : "pass";
}

const WEIGHT = { high: 0, medium: 1, low: 2 } as const;

/** Biggest exposure first, then the quickest to fix. */
function urgency(finding: Finding): number {
  const control = controlFor(finding.module, finding.id);
  return control ? WEIGHT[control.risk] * 10 + (2 - WEIGHT[control.complexity]) : 99;
}

/** Two checks may answer the same question; the reader gets it once. */
function withoutEchoes(findings: Finding[]): Finding[] {
  const seen = new Set(findings.map((item) => `${item.module}:${item.id}`));
  return findings.filter((item) => {
    const same = controlFor(item.module, item.id)?.aliasOf;
    if (!same) return true;
    return !seen.has(same.includes(":") ? same : `${item.module}:${same}`);
  });
}

function sayTitle(finding: Finding): string {
  const control = controlFor(finding.module, finding.id);
  return control ? control[cliLang()].title : finding.id.replaceAll("_", " ");
}

/** Lines cut between words: cutting at the column split "décorative" in two. */
export function wrapWords(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && visibleWidth(line) + 1 + visibleWidth(word) > width) {
      lines.push(line);
      line = "";
    }
    line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  // A single word longer than the line (an address) still has to be cut somewhere.
  return lines.flatMap((item) => wrapAnsi(item, width));
}

function wrapped(label: string, text: string, width: number, paint: ReportPaint): string[] {
  const indent = 4 + label.length + 1;
  return wrapWords(text, Math.max(24, width - indent)).map((line, index) =>
    index === 0 ? `    ${paint.dim(label)} ${line}` : `${" ".repeat(indent)}${line}`
  );
}

export function renderFamilies(findings: Finding[], paint: ReportPaint): string[] {
  const families = [...new Set(findings.map((item) => item.module))];
  return families.map((module) => {
    const own = findings.filter((item) => item.module === module);
    const tally = { fail: 0, warn: 0, pass: 0, untested: 0 };
    for (const item of own) tally[verdictOf(item)] += 1;
    const measured = tally.fail + tally.warn + tally.pass;
    // The short code is what `--only` and `explain` take.
    const name = `${familyName(module).padEnd(12)} ${paint.dim(module.toUpperCase().padEnd(8))}`;
    if (measured === 0) return `  ${name} ${paint.dim(tr("non testé", "not tested"))}`;
    const tone = tally.fail > 0 ? paint.error : tally.warn > 0 ? paint.warn : paint.ok;
    const parts = [
      tally.fail > 0 ? paint.error(`${tally.fail} ${tr("à corriger", "to fix")}`) : "",
      tally.warn > 0 ? paint.warn(`${tally.warn} ${tr("à surveiller", "to watch")}`) : "",
    ].filter(Boolean);
    const said =
      parts.length > 0 ? parts.join(paint.dim(" · ")) : paint.ok(tr("rien à signaler", "all good"));
    return `  ${name} ${tone(bar(tally.pass / measured, 12))} ${paint.dim(`${tally.pass}/${measured}`.padEnd(6))} ${said}`;
  });
}

export function renderFindings(
  findings: Finding[],
  options: { width: number; verbose: boolean; paint: ReportPaint }
): string[] {
  const { width, verbose, paint } = options;
  const lang = cliLang();
  const once = withoutEchoes(findings);
  const by = (verdict: Verdict) =>
    once
      .filter((item) => verdictOf(item) === verdict)
      .sort((left, right) => urgency(left) - urgency(right));
  const fails = by("fail");
  const warns = by("warn");
  const lines: string[] = [];

  if (fails.length > 0) {
    lines.push("", paint.bold(`${tr("À corriger", "To fix")} · ${fails.length}`));
    for (const item of fails) {
      lines.push(
        "",
        `  ${paint.error("✗")} ${paint.bold(sayTitle(item))} ${paint.dim(`· ${item.module}:${item.id}`)}`,
        ...wrapped(tr("Constaté ", "Observed"), observedText(item.observed, lang), width, paint)
      );
      const fix = controlFor(item.module, item.id)?.[lang].fix;
      if (fix) lines.push(...wrapped(tr("Corriger ", "Fix     "), fix, width, paint));
    }
  }
  if (warns.length > 0) {
    lines.push("", paint.bold(`${tr("À surveiller", "To watch")} · ${warns.length}`));
    for (const item of warns) {
      const title = sayTitle(item);
      const [first = "", ...rest] = wrapWords(
        `${title} · ${observedText(item.observed, lang)}`,
        Math.max(24, width - 4)
      );
      const shown = first.startsWith(title)
        ? `${title}${paint.dim(first.slice(title.length))}`
        : first;
      lines.push(`  ${paint.warn("!")} ${shown}`, ...rest.map((line) => `    ${paint.dim(line)}`));
    }
  }
  if (verbose) {
    for (const [verdict, title, glyph] of [
      ["pass", tr("Réussis", "Passed"), paint.ok("✓")],
      ["untested", tr("Non testés", "Not tested"), paint.dim("–")],
    ] as const) {
      const own = by(verdict);
      if (own.length === 0) continue;
      lines.push("", paint.bold(`${title} · ${own.length}`));
      for (const item of own) {
        lines.push(
          `  ${glyph} ${sayTitle(item)} ${paint.dim(`· ${observedText(item.observed, lang)} · ${item.module}:${item.id}`)}`
        );
      }
    }
  }

  const passed = by("pass").length;
  const untested = by("untested").length;
  lines.push("");
  lines.push(
    fails.length === 0
      ? paint.ok(tr("Rien à corriger.", "Nothing to fix."))
      : paint.error(
          count(
            fails.length,
            ["point à corriger.", "points à corriger."],
            ["thing to fix.", "things to fix."]
          )
        )
  );
  lines.push(
    paint.dim(
      `${count(passed, ["contrôle réussi", "contrôles réussis"], ["check passed", "checks passed"])}${
        untested > 0 ? ` · ${untested} ${tr("non testés", "not tested")}` : ""
      }${verbose ? "" : tr(" · --verbose pour les voir", " · --verbose shows them")}`
    )
  );
  const first = fails[0] ?? warns[0];
  if (first) {
    lines.push(
      `${tr("Comprendre un point", "Understand one")} : ${paint.accent(`proofcore explain ${first.module}:${first.id}`)}`
    );
  }
  return lines;
}

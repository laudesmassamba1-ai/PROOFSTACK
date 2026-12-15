/**
 * A real, downloadable PDF report — not a print dialog.
 *
 * The document is generated in the browser with pdf-lib from the same stored ScanResult
 * as the HTML, Markdown and JSON exports. Nothing is recomputed: every score, page row,
 * finding and skipped control comes from the run. The layout is deliberately plain and
 * readable: a print dialog is a promise, a file is a deliverable.
 */
import type { Color, PDFFont, PDFPage } from "pdf-lib";
import type { ControlCopy } from "../pages/app/Scan.js";
import {
  controlCoverage,
  MODULE_TITLES,
  reportFileStem,
  type ScanResultLike,
  STATUS_LABELS,
} from "./report-export.js";
import { inLanguage, timeText, visitStory, visitTitle, whyNotRun } from "./report-visit.js";
import {
  buildResourceTree,
  buildSiteTree,
  fileNameOf,
  flattenResourceTree,
  flattenSiteTree,
  resourceTotals,
} from "./site-structure.js";

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 46;
const CONTENT_W = PAGE_W - MARGIN * 2;
const BOTTOM = 56;
const INK = rgb(0.043, 0.043, 0.043);
const MUTED = rgb(0.36, 0.39, 0.44);
const LINE = rgb(0.89, 0.9, 0.89);
const GREEN = rgb(0.05, 0.62, 0.43);
const ORANGE = rgb(0.71, 0.33, 0.04);
/** The one red of the brand, #b3120f: what fails, and the mark of the house. */
const RED = rgb(0.702, 0.071, 0.059);
const PAPER = rgb(0.933, 0.941, 0.925);
const GREY = rgb(0.42, 0.45, 0.5);

function rgb(r: number, g: number, b: number): Color {
  return { type: "RGB", red: r, green: g, blue: b } as unknown as Color;
}

interface Ctx {
  doc: import("pdf-lib").PDFDocument;
  page: PDFPage;
  pages: PDFPage[];
  y: number;
  /** Title of the chapter being written: repeated at the top of each page it fills. */
  section: string;
  font: PDFFont;
  bold: PDFFont;
  mono: PDFFont;
  fr: boolean;
}

/** Typographic characters the standard PDF fonts do draw, beyond Latin-1. */
const DRAWABLE = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");

/**
 * Text the standard PDF fonts can draw.
 *
 * Accents, quotes, dashes and the euro sign are kept as written. A writing system those fonts
 * do not know becomes "?": a dropped character would make a different word look intended.
 */
function clean(value: string): string {
  return [
    ...value
      .normalize("NFC")
      .replace(/\u202f/g, "\u00a0")
      .replace(/[\u2010\u2011]/g, "-")
      // Code marks belong to Markdown: on paper they are only noise.
      .replace(/`/g, "")
      .replace(/→/g, "›")
      .replace(/←/g, "‹")
      .replace(/≥/g, ">=")
      .replace(/≤/g, "<=")
      .replace(/[\u200b-\u200f\ufeff]/g, ""),
  ]
    .map((character) => {
      const code = character.codePointAt(0) ?? 0;
      if (code === 9) return " ";
      if (code === 10 || (code >= 32 && code < 127) || (code >= 160 && code <= 255)) {
        return character;
      }
      if (code < 160) return "";
      return DRAWABLE.has(character) ? character : "?";
    })
    .join("");
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of clean(text).split(/\r?\n/)) {
    if (!paragraph.trim()) {
      lines.push("");
      continue;
    }
    let line = "";
    for (const word of paragraph.split(/[ \t]+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        line = word;
      } else {
        let chunk = "";
        for (const character of word) {
          if (font.widthOfTextAtSize(chunk + character, size) > maxWidth) {
            lines.push(chunk);
            chunk = character;
          } else {
            chunk += character;
          }
        }
        line = chunk;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

function addPage(ctx: Ctx, options: { cover?: boolean; section?: string } = {}): void {
  const page = ctx.doc.addPage([PAGE_W, PAGE_H]);
  ctx.page = page;
  ctx.pages.push(page);
  ctx.y = PAGE_H - MARGIN;
  ctx.section = options.section ?? ctx.section;
  if (!options.cover) {
    page.drawText(clean(ctx.section), {
      x: MARGIN,
      y: PAGE_H - 30,
      size: 7.5,
      font: ctx.mono,
      color: MUTED,
    });
    page.drawLine({
      start: { x: MARGIN, y: PAGE_H - 38 },
      end: { x: PAGE_W - MARGIN, y: PAGE_H - 38 },
      thickness: 0.5,
      color: LINE,
    });
    ctx.y = PAGE_H - 58;
  }
}

function ensure(ctx: Ctx, height: number, section?: string): void {
  if (ctx.y - height >= BOTTOM) return;
  addPage(ctx, { section });
}

function text(
  ctx: Ctx,
  value: string,
  options: {
    size?: number;
    font?: PDFFont;
    color?: Color;
    indent?: number;
    lineHeight?: number;
    maxWidth?: number;
  } = {}
): void {
  const size = options.size ?? 10;
  const font = options.font ?? ctx.font;
  const color = options.color ?? INK;
  const indent = options.indent ?? 0;
  const maxWidth = options.maxWidth ?? CONTENT_W - indent;
  const lineHeight = options.lineHeight ?? size * 1.42;
  for (const line of wrap(value, font, size, maxWidth)) {
    if (ctx.y - lineHeight < BOTTOM) addPage(ctx);
    if (line) {
      ctx.page.drawText(line, {
        x: MARGIN + indent,
        y: ctx.y - size,
        size,
        font,
        color,
      });
    }
    ctx.y -= lineHeight;
  }
}

function heading(ctx: Ctx, value: string, level: 1 | 2 | 3 = 1): void {
  const size = level === 1 ? 16 : level === 2 ? 12 : 10.5;
  ensure(ctx, size + 24);
  ctx.y -= level === 1 ? 8 : 4;
  text(ctx, value, { size, font: ctx.bold, color: INK });
  ctx.y -= level === 1 ? 5 : 3;
}

function rule(ctx: Ctx): void {
  ensure(ctx, 8);
  ctx.page.drawLine({
    start: { x: MARGIN, y: ctx.y },
    end: { x: PAGE_W - MARGIN, y: ctx.y },
    thickness: 0.5,
    color: LINE,
  });
  ctx.y -= 9;
}

function statusColor(status: string) {
  const normal = status.toUpperCase();
  if (normal === "PASS") return GREEN;
  if (normal === "WARN" || normal === "WARNINGS") return ORANGE;
  if (normal === "FAIL") return RED;
  return GREY;
}

function statusLabel(status: string, fr: boolean): string {
  const label = STATUS_LABELS[status.toLowerCase()] ?? STATUS_LABELS.not_measured;
  return label?.[fr ? "fr" : "en"] ?? status;
}

/** A cell holds one line: what does not fit ends with an ellipsis, never mid-air. */
function fit(value: string, font: PDFFont, size: number, width: number): string {
  if (font.widthOfTextAtSize(value, size) <= width) return value;
  let kept = value;
  while (kept && font.widthOfTextAtSize(`${kept}…`, size) > width) kept = kept.slice(0, -1);
  return `${kept.trimEnd()}…`;
}

function row(
  ctx: Ctx,
  columns: { value: string; width: number; align?: "left" | "right"; color?: Color }[]
): void {
  const size = 8.2;
  const lineHeight = 11.5;
  const headerHeight = 13;
  ensure(ctx, headerHeight + 4);
  let x = MARGIN;
  for (const column of columns) {
    const value = clean(column.value);
    const width = column.width * CONTENT_W;
    const clipped = fit(value, ctx.font, size, width - 6);
    const drawWidth = ctx.font.widthOfTextAtSize(clipped, size);
    ctx.page.drawText(clipped, {
      x: column.align === "right" ? x + width - drawWidth - 4 : x,
      y: ctx.y - size,
      size,
      font: ctx.font,
      color: column.color ?? INK,
    });
    x += width;
  }
  ctx.y -= lineHeight;
}

function tableHeader(ctx: Ctx, columns: { label: string; width: number; align?: "right" }[]): void {
  ensure(ctx, 20);
  const size = 7.6;
  let x = MARGIN;
  for (const column of columns) {
    const label = clean(column.label);
    const width = column.width * CONTENT_W;
    ctx.page.drawText(label, {
      x: column.align === "right" ? x + width - ctx.bold.widthOfTextAtSize(label, size) - 4 : x,
      y: ctx.y - size,
      size,
      font: ctx.bold,
      color: MUTED,
    });
    x += column.width * CONTENT_W;
  }
  ctx.y -= 12;
  ctx.page.drawLine({
    start: { x: MARGIN, y: ctx.y },
    end: { x: PAGE_W - MARGIN, y: ctx.y },
    thickness: 0.6,
    color: INK,
  });
  ctx.y -= 7;
}

const counted = (n: number, one: string, many: string) => `${n} ${n < 2 ? one : many}`;
const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
function moduleTitle(module: string, fr: boolean): string {
  return MODULE_TITLES[module]?.[fr ? "fr" : "en"] ?? module.toUpperCase();
}

function moneyDate(iso: string, fr: boolean): string {
  try {
    return new Date(iso).toLocaleString(fr ? "fr-FR" : "en-US", {
      dateStyle: "long",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}

/** The document itself. No browser is needed: the tests read the same bytes a person gets. */
export async function buildPdfReport(
  stored: ScanResultLike,
  controls: Record<string, ControlCopy>,
  fr: boolean
): Promise<Uint8Array> {
  const result = inLanguage(stored, controls, fr);
  const { PDFDocument, StandardFonts } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  doc.setTitle(`PROOFCORE - ${result.url}`);
  doc.setAuthor("PROOFCORE");
  doc.setSubject(fr ? "Rapport d'analyse de site" : "Site analysis report");
  doc.setCreator("PROOFCORE");

  const ctx: Ctx = {
    doc,
    page: doc.addPage([PAGE_W, PAGE_H]),
    pages: [],
    y: PAGE_H - MARGIN,
    section: "PROOFCORE",
    font: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    mono: await doc.embedFont(StandardFonts.Courier),
    fr,
  };
  ctx.pages.push(ctx.page);

  const modules = result.modules ?? [];
  const totals = modules.reduce(
    (acc, module) => ({
      pass: acc.pass + module.passed,
      warn: acc.warn + module.warnings,
      fail: acc.fail + module.failed,
      skipped: acc.skipped + module.skipped,
    }),
    { pass: 0, warn: 0, fail: 0, skipped: 0 }
  );
  const site = result.site;
  const measured = site ? site.pages.filter((page) => page.measured).length : 0;
  const score = result.score?.score ?? null;

  const coverage = controlCoverage(result, controls);
  const share = Math.round((result.score?.coverage ?? 0) * 100);
  /** Chapters in reading order; their numbers follow what this report really contains. */
  const chapters = [
    { id: "summary", title: fr ? "Synthèse et verdicts" : "Summary and verdicts" },
    { id: "visit", title: visitTitle(fr) },
    { id: "findings", title: fr ? "Constats et correctifs" : "Findings and fixes" },
    { id: "gaps", title: fr ? "Ce qui n'a pas été vérifié" : "What was not checked" },
    ...(site
      ? [{ id: "site", title: fr ? "Structure du site et pages" : "Site structure and pages" }]
      : []),
    { id: "method", title: fr ? "Méthode et glossaire" : "Method and glossary" },
  ];
  const open = (id: string): void => {
    const at = chapters.findIndex((chapter) => chapter.id === id);
    const title = `${at + 1}. ${chapters[at]?.title ?? ""}`;
    addPage(ctx, { section: title });
    heading(ctx, title, 1);
  };

  // ------------------------------------------------------------------ cover
  ctx.page.drawRectangle({ x: 0, y: PAGE_H - 10, width: PAGE_W, height: 10, color: RED });
  ctx.y = PAGE_H - 70;
  text(ctx, "PROOFCORE", { size: 12, font: ctx.bold, color: RED });
  ctx.y -= 26;
  text(ctx, fr ? "Rapport d'analyse" : "Analysis report", {
    size: 34,
    font: ctx.bold,
    lineHeight: 42,
  });
  ctx.y -= 6;
  text(ctx, result.url, { size: 11, font: ctx.mono });
  if (result.finalUrl !== result.url) {
    text(ctx, `→ ${result.finalUrl}`, { size: 9, font: ctx.mono, color: MUTED });
  }
  text(ctx, moneyDate(result.scannedAt, fr), { size: 9.5, color: MUTED });
  ctx.y -= 26;
  const boxTop = ctx.y;
  ctx.page.drawRectangle({
    x: MARGIN,
    y: boxTop - 104,
    width: CONTENT_W,
    height: 104,
    color: PAPER,
  });
  // Without a score, the figure that matters is what fails.
  const scoreText = String(score ?? totals.fail);
  ctx.page.drawText(scoreText, {
    x: MARGIN + 20,
    y: boxTop - 72,
    size: 56,
    font: ctx.bold,
    color: INK,
  });
  const beside = MARGIN + 150;
  const facts = [
    score === null
      ? fr
        ? `${totals.fail < 2 ? "Échec relevé" : "Échecs relevés"}, sans score global : une seule page lue`
        : `${totals.fail === 1 ? "Failure" : "Failures"} found, no overall score: one page read`
      : fr
        ? `Score global sur 100, pour une couverture de ${share} %`
        : `Overall score out of 100, with ${share}% coverage`,
    fr
      ? `${counted(totals.pass, "réussi", "réussis")}, ${counted(totals.warn, "avertissement", "avertissements")}, ${counted(totals.fail, "échec", "échecs")}`
      : `${totals.pass} passed, ${counted(totals.warn, "warning", "warnings")}, ${counted(totals.fail, "failure", "failures")}`,
    fr
      ? `${counted(totals.skipped, "contrôle non fait", "contrôles non faits")}, ${totals.skipped < 2 ? "nommé" : "nommés"} avec ${totals.skipped < 2 ? "sa" : "leur"} raison`
      : `${counted(totals.skipped, "check", "checks")} not done, each named with its reason`,
    result.totalDurationMs === undefined
      ? fr
        ? `Page lue en ${timeText(result.durationMs, fr)}`
        : `Page read in ${timeText(result.durationMs, fr)}`
      : fr
        ? `Scan complet en ${timeText(result.totalDurationMs, fr)}`
        : `Whole scan took ${timeText(result.totalDurationMs, fr)}`,
  ];
  facts.forEach((fact, index) => {
    ctx.page.drawText(fit(clean(fact), index === 0 ? ctx.bold : ctx.font, 9.5, 340), {
      x: beside,
      y: boxTop - 28 - index * 18,
      size: 9.5,
      font: index === 0 ? ctx.bold : ctx.font,
      color: index === 0 ? INK : MUTED,
    });
  });
  ctx.y = boxTop - 134;
  text(ctx, fr ? "Dans ce rapport" : "In this report", { size: 12, font: ctx.bold });
  ctx.y -= 6;
  chapters.forEach((chapter, index) => {
    ctx.page.drawText(String(index + 1), {
      x: MARGIN,
      y: ctx.y - 10,
      size: 10,
      font: ctx.bold,
      color: RED,
    });
    text(ctx, chapter.title, { size: 10, indent: 20, lineHeight: 18 });
  });
  ctx.y -= 18;
  text(
    ctx,
    fr
      ? "Ce document vient du résultat enregistré, sans recalcul. Un contrôle non fait est nommé, jamais présenté comme réussi."
      : "This document comes from the stored result, with nothing recomputed. A check that was not done is named, never presented as passed.",
    { size: 9, color: MUTED }
  );

  // ---------------------------------------------------------------- summary
  open("summary");
  text(
    ctx,
    fr
      ? `${result.finalUrl} a répondu HTTP ${result.status} en ${timeText(result.durationMs, fr)}. Le rapport couvre ${site ? `${site.pages.length} URL découvertes et ${measured} pages mesurées` : "la page nommée"}.`
      : `${result.finalUrl} answered HTTP ${result.status} in ${timeText(result.durationMs, fr)}. The report covers ${site ? `${site.pages.length} discovered URLs and ${measured} measured pages` : "the named page"}.`,
    { size: 9.5 }
  );
  ctx.y -= 8;
  if (result.score) {
    text(
      ctx,
      fr
        ? `Score ${result.score.score}/100 · couverture ${Math.round(result.score.coverage * 100)} %${result.score.provisional ? " · provisoire" : ""}.`
        : `Score ${result.score.score}/100 · coverage ${Math.round(result.score.coverage * 100)}%${result.score.provisional ? " · provisional" : ""}.`,
      { size: 9, color: MUTED }
    );
  }
  text(
    ctx,
    fr
      ? `Constats : ${totals.pass} réussis, ${totals.warn} avertissements, ${totals.fail} échecs, ${totals.skipped} ignorés. Un contrôle ignoré n'est pas un contrôle réussi.`
      : `Findings: ${totals.pass} passed, ${totals.warn} warnings, ${totals.fail} failures, ${totals.skipped} skipped. A skipped control is not a pass.`,
    { size: 9, color: MUTED }
  );
  ctx.y -= 16;

  tableHeader(ctx, [
    { label: "Module", width: 0.33 },
    { label: fr ? "Réussis" : "Passed", width: 0.1, align: "right" },
    { label: fr ? "Avert." : "Warnings", width: 0.1, align: "right" },
    { label: fr ? "Échecs" : "Failed", width: 0.1, align: "right" },
    { label: fr ? "Non faits" : "Not done", width: 0.11, align: "right" },
    { label: "Score", width: 0.1, align: "right" },
    { label: "  Verdict", width: 0.16 },
  ]);
  for (const module of modules) {
    row(ctx, [
      { value: moduleTitle(module.module, fr), width: 0.33 },
      { value: String(module.passed), width: 0.1, align: "right", color: GREEN },
      { value: String(module.warnings), width: 0.1, align: "right", color: ORANGE },
      { value: String(module.failed), width: 0.1, align: "right", color: RED },
      { value: String(module.skipped), width: 0.11, align: "right", color: GREY },
      { value: `${module.score}/100`, width: 0.1, align: "right" },
      {
        value: `  ${statusLabel(module.verdict, fr)}`,
        width: 0.16,
        color: statusColor(module.verdict),
      },
    ]);
  }
  ctx.y -= 6;
  rule(ctx);
  text(
    ctx,
    fr
      ? "Le score est une borne basse de Wilson sur le taux de réussite pondéré par le risque, multipliée par la couverture. Il baisse quand des pages ou des contrôles manquent ; il ne peut pas être gonflé par un contrôle non exécuté."
      : "The score is a Wilson lower bound on the risk-weighted pass rate, multiplied by coverage. It falls when pages or controls are missing; a control that did not run cannot inflate it.",
    { size: 8.2, color: MUTED }
  );

  // ------------------------------------------------------------------ visit
  open("visit");
  const story = visitStory(result, fr);
  text(ctx, story.intro, { size: 10 });
  ctx.y -= 10;
  for (const step of story.steps) {
    ensure(ctx, 34);
    ctx.page.drawRectangle({
      x: MARGIN,
      y: ctx.y - 9,
      width: 6,
      height: 6,
      color: step.done ? INK : ORANGE,
    });
    text(ctx, step.done ? step.label : `${step.label} (${step.state})`, {
      size: 10,
      font: ctx.bold,
      indent: 16,
    });
    if (step.detail) text(ctx, step.detail, { size: 9, color: MUTED, indent: 16 });
    ctx.y -= 5;
  }

  // --------------------------------------------------------------- findings
  open("findings");
  const order = ["FAIL", "WARN", "PASS"];
  const judged = result.findings.filter((finding) => order.includes(finding.status.toUpperCase()));
  for (const module of ["fail", "clean", "flow", "world", "exit", "offense"]) {
    const findings = judged
      .filter((finding) => finding.module === module)
      .sort(
        (a, b) => order.indexOf(a.status.toUpperCase()) - order.indexOf(b.status.toUpperCase())
      );
    if (findings.length === 0) continue;
    heading(ctx, moduleTitle(module, fr), 2);
    for (const finding of findings) {
      ensure(ctx, 48);
      const control = controls[`${finding.module}:${finding.id}`];
      const passed = finding.status.toUpperCase() === "PASS";
      const tone = statusColor(finding.status);
      const status = statusLabel(finding.status, fr);
      ctx.page.drawText(clean(status), {
        x: MARGIN,
        y: ctx.y - 9,
        size: 8,
        font: ctx.bold,
        color: tone,
      });
      const indent = 84;
      text(ctx, control?.title ?? finding.id, { size: 9.5, font: ctx.bold, indent });
      text(ctx, finding.observed, { size: 8.8, indent });
      // What works needs no explanation; what does not gets its reason and its remedy.
      if (!passed) {
        text(ctx, finding.why, { size: 8.4, color: MUTED, indent });
        if (control) {
          text(ctx, `${fr ? "À faire :" : "To do:"} ${control.fix}`, { size: 8.6, indent });
          text(ctx, `${fr ? "Vérifier :" : "Check:"} ${control.verify}`, {
            size: 8.4,
            color: MUTED,
            indent,
          });
        }
      }
      ctx.y -= 6;
    }
    ctx.y -= 6;
  }
  if (judged.length === 0) {
    text(ctx, fr ? "Aucun constat enregistré." : "No findings recorded.", {
      size: 9,
      color: MUTED,
    });
  }

  // ------------------------------------------------------------------- gaps
  open("gaps");
  text(
    ctx,
    fr
      ? "Chaque ligne est un angle mort de ce scan, avec sa raison. Ce n'est ni un échec ni une réussite."
      : "Each line is a blind spot of this scan, with its reason. It is neither a failure nor a pass.",
    { size: 9.5 }
  );
  ctx.y -= 8;
  const skipped = result.findings.filter(
    (finding) => !order.includes(finding.status.toUpperCase())
  );
  const gaps = [
    ...skipped.map((finding) => ({
      module: finding.module,
      title: controls[`${finding.module}:${finding.id}`]?.title ?? finding.id,
      reason: finding.observed,
    })),
    ...coverage.entries
      .filter((entry) => entry.status === "absent")
      .map((entry) => ({
        module: entry.module,
        title: entry.copy?.title ?? entry.id,
        reason: whyNotRun(entry, result, fr),
      })),
  ];
  for (const module of [...new Set(gaps.map((gap) => gap.module))]) {
    const own = gaps.filter((gap) => gap.module === module);
    heading(ctx, moduleTitle(module, fr), 2);
    // One reason shared by many controls is said once, above their names.
    for (const reason of [...new Set(own.map((gap) => gap.reason))]) {
      const names = own.filter((gap) => gap.reason === reason).map((gap) => gap.title);
      ensure(ctx, 30);
      text(ctx, capital(reason), { size: 9, font: ctx.bold });
      text(ctx, names.join(" ; "), { size: 8.6, color: MUTED });
      ctx.y -= 5;
    }
  }
  if (gaps.length === 0) {
    text(
      ctx,
      coverage.total === 0
        ? fr
          ? "Le catalogue des contrôles n'a pas pu être chargé : les contrôles absents ne peuvent pas être nommés."
          : "The control catalogue could not be loaded: missing controls cannot be named."
        : fr
          ? "Tous les contrôles du catalogue ont donné un verdict."
          : "Every control of the catalogue gave a verdict.",
      { size: 9, color: MUTED }
    );
  }

  // ------------------------------------------------------------------ site
  if (site) {
    open("site");
    text(
      ctx,
      fr
        ? `${site.pages.length} URL découvertes, ${measured} mesurées, ${site.pages.length - measured} non mesurées. ${site.requests} requêtes d'exploration en ${timeText(site.durationMs, fr)}. robots.txt : ${site.robots?.found ? "trouvé" : "absent"} · sitemap : ${site.sitemap?.found ? "trouvé" : "absent"}.`
        : `${site.pages.length} URLs discovered, ${measured} measured, ${site.pages.length - measured} not measured. ${site.requests} crawl requests in ${timeText(site.durationMs, fr)}. robots.txt: ${site.robots?.found ? "found" : "absent"} · sitemap: ${site.sitemap?.found ? "found" : "absent"}.`,
      { size: 9.5 }
    );
    if (site.truncated) {
      text(
        ctx,
        fr
          ? `Exploration interrompue par la limite de ${site.truncatedBy}. Le rapport ne couvre qu'une partie du site.`
          : `Crawl stopped at the ${site.truncatedBy} limit. The report covers part of the site.`,
        { size: 9, color: ORANGE }
      );
    }
    ctx.y -= 8;
    heading(ctx, fr ? "Hiérarchie des URL" : "URL hierarchy", 2);
    text(
      ctx,
      fr
        ? "Chaque segment de chemin est un dossier, sauf le dernier quand il nomme un document (page.html) : une ligne avec HTTP est une page réellement lue. Cette hiérarchie décrit les URL publiques, pas les fichiers du serveur."
        : "Each path segment is a folder, except the last when it names a document (page.html): a line with HTTP is a page actually read. This hierarchy describes public URLs, not server files.",
      { size: 8.5, color: MUTED }
    );
    ctx.y -= 6;
    for (const { node, depth } of flattenSiteTree(buildSiteTree(site.pages))) {
      ensure(ctx, 14);
      const indent = 8 + depth * 14;
      const name = node.name === "/" ? "/" : node.file ? node.name : `${node.name}/`;
      text(ctx, name, {
        size: 8.5,
        font: ctx.mono,
        indent,
        lineHeight: 12,
      });
      text(
        ctx,
        node.page
          ? `HTTP ${node.page.status} · ${node.page.measured ? (fr ? "mesurée" : "measured") : fr ? "non mesurée" : "not measured"} · ${Math.max(1, Math.round((node.page.bytes ?? 0) / 1024))} kB`
          : counted(node.pages, "page", "pages"),
        { size: 7.5, color: MUTED, indent: indent + 10, lineHeight: 12 }
      );
    }
    ctx.y -= 8;
    heading(ctx, fr ? "Fichiers et ressources" : "Files and resources", 2);
    const resources = buildResourceTree(site.pages);
    const resourceCount = resourceTotals(resources);
    text(
      ctx,
      fr
        ? `${counted(resourceCount.files, "fichier référencé", "fichiers référencés")} dans ${counted(resourceCount.folders, "dossier", "dossiers")}. Cette arborescence liste les fichiers réellement référencés par les pages lues, sous leurs dossiers d’URL. Les fichiers chargés uniquement par JavaScript peuvent manquer.`
        : `${counted(resourceCount.files, "referenced file", "referenced files")} in ${counted(resourceCount.folders, "folder", "folders")}. This tree lists files the read pages actually reference, under their URL folders. Files loaded only by JavaScript may be missing.`,
      { size: 8.5, color: MUTED }
    );
    ctx.y -= 4;
    if (resourceCount.files === 0) {
      text(
        ctx,
        fr
          ? "Aucun fichier lié observé dans le HTML lu."
          : "No linked file observed in the HTML that was read.",
        { size: 8.5, color: MUTED }
      );
    } else {
      let shown = 0;
      let truncated = false;
      for (const { node, depth } of flattenResourceTree(resources)) {
        if (truncated) break;
        ensure(ctx, 12);
        if (depth > 0) {
          text(ctx, `${node.name}/`, {
            size: 8.2,
            font: ctx.mono,
            indent: 8 + depth * 12,
            lineHeight: 11.5,
          });
        }
        for (const file of node.files) {
          if (shown >= 160) {
            text(
              ctx,
              fr ? "... liste tronquée à 160 fichiers." : "... list truncated at 160 files.",
              { size: 8, color: MUTED, indent: 10 + depth * 12 }
            );
            truncated = true;
            break;
          }
          ensure(ctx, 11);
          text(ctx, `${fileNameOf(file.url)}  [${file.kind}]`, {
            size: 7.8,
            indent: 10 + depth * 12,
            lineHeight: 11,
          });
          shown += 1;
        }
      }
    }
    ctx.y -= 8;
    heading(ctx, fr ? "Inventaire complet des pages" : "Complete page inventory", 2);
    tableHeader(ctx, [
      { label: "#", width: 0.05, align: "right" },
      { label: fr ? "  Chemin" : "  Path", width: 0.46 },
      { label: "HTTP", width: 0.08, align: "right" },
      { label: fr ? "  Mesure" : "  Measured", width: 0.14 },
      { label: fr ? "ko" : "kB", width: 0.08, align: "right" },
      { label: fr ? "Prof." : "Depth", width: 0.08, align: "right" },
    ]);
    site.pages.forEach((page, index) => {
      let path = page.finalUrl;
      try {
        path = new URL(page.finalUrl).pathname;
      } catch {
        /* keep the raw URL */
      }
      row(ctx, [
        { value: String(index + 1), width: 0.05, align: "right" },
        { value: `  ${path}`, width: 0.46 },
        { value: String(page.status), width: 0.08, align: "right" },
        {
          value: page.measured
            ? page.findings === undefined
              ? fr
                ? "  sans détail"
                : "  no detail"
              : fr
                ? "  mesurée"
                : "  measured"
            : fr
              ? "  non mesurée"
              : "  not measured",
          width: 0.14,
          color: page.measured ? GREEN : GREY,
        },
        { value: String(Math.max(1, Math.round(page.bytes / 1024))), width: 0.08, align: "right" },
        { value: String(page.depth), width: 0.08, align: "right" },
      ]);
    });

    if (site.skipped.length > 0) {
      ctx.y -= 8;
      heading(ctx, fr ? "Pages non suivies" : "Pages not followed", 2);
      for (const skipped of site.skipped) {
        text(ctx, `${skipped.url} - ${skipped.reason}`, { size: 7.8, color: MUTED });
      }
    }
  }

  // --------------------------------------------------------------- method
  open("method");
  for (const paragraph of fr
    ? [
        "Le rapport est construit à partir du résultat stocké du scan. Chaque page listée a été demandée par le crawl ; une page mesurée est passée au jeu de contrôles. Une page découverte mais non mesurée est nommée comme telle.",
        "Les contrôles sont exécutés par six lectures indépendantes : FAIL (sécurité et défauts), CLEAN (qualité de l'interface), FLOW (parcours et transactions), WORLD (internationalisation), EXIT (portabilité des données) et OFFENSE (surface d'attaque). Un contrôle qui ne peut pas être jugé est nommé avec sa raison ; il n'est jamais compté comme réussi.",
        "Les limites sont explicites : une application monopage dont le navigateur ne rend pas le DOM, un formulaire de connexion qui exige un second facteur, un CAPTCHA, ou un accès refusé par le site ne peuvent pas être mesurés par ce scan. Le rapport le dit au lieu de deviner.",
        "La hiérarchie des URL est déduite des adresses réellement découvertes. Elle ne représente pas l'arborescence des fichiers du serveur, qui n'est pas publique et que le scan ne prétend pas connaître.",
        "Les exports Markdown et JSON contiennent les mêmes données ; le PDF est un rendu de ce même résultat, sans recalcul.",
      ]
    : [
        "The report is built from the stored scan result. Every listed page was requested by the crawl; a measured page went through the control set. A discovered but unmeasured page is named as such.",
        "Controls run as six independent readings: FAIL (security and defects), CLEAN (interface quality), FLOW (journeys and transactions), WORLD (internationalisation), EXIT (data portability) and OFFENSE (attack surface). A control that cannot be judged is named with its reason; it is never counted as passed.",
        "Limits are explicit: a single-page application the browser cannot render, a login that requires a second factor, a CAPTCHA, or an access the site refuses cannot be measured by this scan. The report says so rather than guessing.",
        "The URL hierarchy is derived from the addresses actually discovered. It is not the server's file tree, which is not public and which the scan does not claim to know.",
        "Markdown and JSON exports carry the same data; the PDF is a rendering of that same result, with no recomputation.",
      ]) {
    text(ctx, paragraph, { size: 9, color: INK });
    ctx.y -= 6;
  }
  ctx.y -= 10;
  heading(ctx, fr ? "Glossaire" : "Glossary", 2);
  for (const [term, definition] of Object.entries(
    fr
      ? {
          Réussi: "Le contrôle a été exécuté et le site respecte la règle.",
          Avertissement: "Le contrôle a été exécuté et un risque modéré a été observé.",
          Échec: "Le contrôle a été exécuté et la règle n'est pas respectée.",
          "Non fait":
            "Le contrôle n'a pas pu être jugé. La raison est donnée ; ce n'est pas un succès.",
          Mesurée: "La page est passée au jeu de contrôles.",
          "Non mesurée": "La page a été découverte mais n'a pas été mesurée.",
        }
      : {
          Pass: "The control ran and the site satisfies the rule.",
          Warning: "The control ran and a moderate risk was observed.",
          Fail: "The control ran and the rule is not satisfied.",
          "Not done": "The control could not be judged. The reason is given; this is not a pass.",
          Measured: "The page went through the control set.",
          "Not measured": "The page was discovered but was not measured.",
        }
  )) {
    ensure(ctx, 20);
    text(ctx, `${term}${fr ? " :" : ":"} ${definition}`, {
      size: 8.6,
      color: MUTED,
    });
  }

  // ---------------------------------------------------------------- footer
  const total = ctx.pages.length;
  for (const [index, page] of ctx.pages.entries()) {
    page.drawLine({
      start: { x: MARGIN, y: 40 },
      end: { x: PAGE_W - MARGIN, y: 40 },
      thickness: 0.4,
      color: LINE,
    });
    page.drawText(fit(clean(`PROOFCORE · ${result.url}`), ctx.mono, 6.8, CONTENT_W - 50), {
      x: MARGIN,
      y: 28,
      size: 6.8,
      font: ctx.mono,
      color: MUTED,
    });
    page.drawText(`${index + 1} / ${total}`, {
      x: PAGE_W - MARGIN - 28,
      y: 28,
      size: 7,
      font: ctx.mono,
      color: MUTED,
    });
  }

  return doc.save();
}

export async function downloadPdfReport(
  result: ScanResultLike,
  controls: Record<string, ControlCopy>,
  fr: boolean
): Promise<void> {
  const bytes = await buildPdfReport(result, controls, fr);
  const blob = new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = `${reportFileStem(result)}.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 3000);
}

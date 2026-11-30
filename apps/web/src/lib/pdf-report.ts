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
import { reportFileStem, type ScanResultLike } from "./report-export.js";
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
const INK = rgb(0.09, 0.086, 0.1);
const MUTED = rgb(0.36, 0.39, 0.44);
const LINE = rgb(0.89, 0.9, 0.89);
const GREEN = rgb(0.05, 0.62, 0.43);
const ORANGE = rgb(0.71, 0.33, 0.04);
const RED = rgb(0.86, 0.15, 0.15);
const GREY = rgb(0.42, 0.45, 0.5);
const ACCENT = rgb(0.05, 0.42, 0.36);

function rgb(r: number, g: number, b: number): Color {
  return { type: "RGB", red: r, green: g, blue: b } as unknown as Color;
}

interface Ctx {
  doc: import("pdf-lib").PDFDocument;
  page: PDFPage;
  pages: PDFPage[];
  y: number;
  font: PDFFont;
  bold: PDFFont;
  mono: PDFFont;
  fr: boolean;
}

function clean(value: string): string {
  return value
    .replace(/→/g, "->")
    .replace(/←/g, "<-")
    .replace(/✓/g, "ok")
    .replace(/✕/g, "x")
    .replace(/⚠/g, "!")
    .replace(/·/g, "-")
    .replace(/[—–]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, "...")
    .replace(/œ/g, "oe")
    .replace(/Œ/g, "OE")
    .replace(/≥/g, ">=")
    .replace(/≤/g, "<=")
    .replace(/×/g, "x")
    .split("")
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code === 9 || code === 10 || code === 13 || (code >= 32 && code <= 255);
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
    for (const word of paragraph.split(/\s+/)) {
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
  if (!options.cover) {
    page.drawText(clean(options.section ?? "PROOFCORE"), {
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
    if (ctx.y - lineHeight < BOTTOM) addPage(ctx, { section: "PROOFCORE" });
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
  text(ctx, value, { size, font: ctx.bold, color: level === 1 ? INK : ACCENT });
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
  if (normal === "WARN") return ORANGE;
  if (normal === "FAIL") return RED;
  return GREY;
}

function statusLabel(status: string, fr: boolean): string {
  const normal = status.toLowerCase();
  if (normal === "pass") return fr ? "Réussi" : "Pass";
  if (normal === "warn") return fr ? "Avertissement" : "Warning";
  if (normal === "fail") return fr ? "Échec" : "Fail";
  if (normal === "skipped" || normal === "pending") return fr ? "Ignoré" : "Skipped";
  return fr ? "Non mesuré" : "Not measured";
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
    const clipped =
      ctx.font.widthOfTextAtSize(value, size) > width - 4
        ? `${value.slice(0, Math.max(1, Math.floor((width / ctx.font.widthOfTextAtSize("M", size)) * 1.65)))}`
        : value;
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

function tableHeader(ctx: Ctx, columns: { label: string; width: number }[], _fr: boolean): void {
  ensure(ctx, 20);
  const size = 7.2;
  let x = MARGIN;
  for (const column of columns) {
    ctx.page.drawText(clean(column.label).toUpperCase(), {
      x,
      y: ctx.y - size,
      size,
      font: ctx.bold,
      color: MUTED,
    });
    x += column.width * CONTENT_W;
  }
  ctx.y -= 8;
  ctx.page.drawLine({
    start: { x: MARGIN, y: ctx.y },
    end: { x: PAGE_W - MARGIN, y: ctx.y },
    thickness: 0.6,
    color: INK,
  });
  ctx.y -= 7;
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

export async function downloadPdfReport(
  result: ScanResultLike,
  controls: Record<string, ControlCopy>,
  fr: boolean
): Promise<void> {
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

  // ------------------------------------------------------------------ cover
  ctx.y = PAGE_H - 96;
  text(ctx, "PROOFCORE", { size: 11, font: ctx.bold, color: ACCENT });
  ctx.y -= 18;
  text(ctx, fr ? "Rapport d'analyse de site" : "Site analysis report", {
    size: 28,
    font: ctx.bold,
  });
  ctx.y -= 8;
  text(ctx, result.url, { size: 11, font: ctx.mono, color: MUTED });
  if (result.finalUrl !== result.url) {
    text(ctx, `→ ${result.finalUrl}`, { size: 9, font: ctx.mono, color: MUTED });
  }
  text(ctx, moneyDate(result.scannedAt, fr), { size: 9, color: MUTED });
  ctx.y -= 28;
  ctx.page.drawRectangle({
    x: MARGIN,
    y: ctx.y - 76,
    width: CONTENT_W,
    height: 76,
    color: rgb(0.95, 0.97, 0.96),
    borderColor: LINE,
    borderWidth: 0.6,
  });
  ctx.page.drawText(score === null ? "-" : String(score), {
    x: MARGIN + 18,
    y: ctx.y - 56,
    size: 42,
    font: ctx.bold,
    color: score === null ? GREY : score >= 80 ? GREEN : score >= 50 ? ORANGE : RED,
  });
  ctx.page.drawText(fr ? "score global / 100" : "overall score / 100", {
    x: MARGIN + 112,
    y: ctx.y - 30,
    size: 10,
    font: ctx.bold,
    color: INK,
  });
  ctx.page.drawText(
    fr
      ? `Couverture : ${Math.round((result.score?.coverage ?? 0) * 100)} % · ${totals.pass} réussis · ${totals.warn} avertissements · ${totals.fail} échecs · ${totals.skipped} ignorés`
      : `Coverage: ${Math.round((result.score?.coverage ?? 0) * 100)}% · ${totals.pass} passed · ${totals.warn} warnings · ${totals.fail} failures · ${totals.skipped} skipped`,
    { x: MARGIN + 112, y: ctx.y - 46, size: 8.5, font: ctx.font, color: MUTED }
  );
  ctx.page.drawText(
    fr
      ? `${site ? `${site.pages.length} pages découvertes, ${measured} mesurées` : "analyse d'une page"}`
      : `${site ? `${site.pages.length} pages discovered, ${measured} measured` : "single-page analysis"}`,
    { x: MARGIN + 112, y: ctx.y - 60, size: 8.5, font: ctx.font, color: MUTED }
  );
  ctx.y -= 102;
  text(
    ctx,
    fr
      ? "Ce document est produit par le moteur PROOFCORE à partir du résultat stocké. Les contrôles non exécutés sont nommés, jamais présentés comme réussis. La méthode, les limites et le glossaire ferment le rapport."
      : "This document is produced by the PROOFCORE engine from the stored result. Controls that did not run are named, never presented as passed. Method, limits and glossary close the report.",
    { size: 9, color: MUTED }
  );
  ctx.y -= 18;
  text(ctx, fr ? "Chapitres" : "Chapters", { size: 10, font: ctx.bold, color: INK });
  for (const chapter of [
    fr ? "1. Synthèse et verdicts par module" : "1. Summary and module verdicts",
    fr
      ? "2. Structure du site, hiérarchie des URL et fichiers"
      : "2. Site structure, URL hierarchy and files",
    fr ? "3. Inventaire complet des pages" : "3. Complete page inventory",
    fr ? "4. Constats, causes et correctifs" : "4. Findings, causes and fixes",
    fr ? "5. Méthode, couverture et limites" : "5. Method, coverage and limits",
  ]) {
    text(ctx, chapter, { size: 9, color: MUTED, indent: 8 });
  }

  // ---------------------------------------------------------------- summary
  addPage(ctx, { section: fr ? "1. Synthèse" : "1. Summary" });
  heading(ctx, fr ? "1. Synthèse et verdicts" : "1. Summary and verdicts", 1);
  text(
    ctx,
    fr
      ? `${result.finalUrl} a répondu HTTP ${result.status} en ${result.durationMs} ms. Le rapport couvre ${site ? `${site.pages.length} URL découvertes et ${measured} pages mesurées` : "la page nommée"}.`
      : `${result.finalUrl} answered HTTP ${result.status} in ${result.durationMs} ms. The report covers ${site ? `${site.pages.length} discovered URLs and ${measured} measured pages` : "the named page"}.`,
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

  tableHeader(
    ctx,
    [
      { label: fr ? "Module" : "Module", width: 0.27 },
      { label: "Pass", width: 0.1 },
      { label: "Warn", width: 0.1 },
      { label: "Fail", width: 0.1 },
      { label: fr ? "Ignorés" : "Skipped", width: 0.12 },
      { label: "Score", width: 0.1 },
      { label: fr ? "Verdict" : "Verdict", width: 0.21 },
    ],
    fr
  );
  for (const module of modules) {
    row(ctx, [
      { value: module.module.toUpperCase(), width: 0.27 },
      { value: String(module.passed), width: 0.1, align: "right", color: GREEN },
      { value: String(module.warnings), width: 0.1, align: "right", color: ORANGE },
      { value: String(module.failed), width: 0.1, align: "right", color: RED },
      { value: String(module.skipped), width: 0.12, align: "right", color: GREY },
      { value: `${module.score}/100`, width: 0.1, align: "right" },
      { value: module.verdict, width: 0.21, color: statusColor(module.verdict) },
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

  // ------------------------------------------------------------------ site
  if (site) {
    const structureTitle = fr
      ? "2. Structure du site et hiérarchie des URL"
      : "2. Site structure and URL hierarchy";
    addPage(ctx, { section: structureTitle });
    heading(ctx, structureTitle, 1);
    text(
      ctx,
      fr
        ? `${site.pages.length} URL découvertes, ${measured} mesurées, ${site.pages.length - measured} non mesurées. ${site.requests} requêtes d'exploration en ${site.durationMs} ms. robots.txt : ${site.robots?.found ? "trouvé" : "absent"} · sitemap : ${site.sitemap?.found ? "trouvé" : "absent"}.`
        : `${site.pages.length} URLs discovered, ${measured} measured, ${site.pages.length - measured} not measured. ${site.requests} crawl requests in ${site.durationMs} ms. robots.txt: ${site.robots?.found ? "found" : "absent"} · sitemap: ${site.sitemap?.found ? "found" : "absent"}.`,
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
          : `${node.pages} ${fr ? "page(s)" : "page(s)"}`,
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
        ? `${resourceCount.files} fichier(s) référencé(s) dans ${resourceCount.folders} dossier(s). Cette arborescence liste les fichiers réellement référencés par les pages lues, sous leurs dossiers d’URL. Les fichiers chargés uniquement par JavaScript peuvent manquer.`
        : `${resourceCount.files} referenced file(s) in ${resourceCount.folders} folder(s). This tree lists files the read pages actually reference, under their URL folders. Files loaded only by JavaScript may be missing.`,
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
    tableHeader(
      ctx,
      [
        { label: "#", width: 0.05 },
        { label: fr ? "Chemin" : "Path", width: 0.46 },
        { label: "HTTP", width: 0.08 },
        { label: fr ? "Mesure" : "Measured", width: 0.14 },
        { label: "kB", width: 0.08 },
        { label: fr ? "Prof." : "Depth", width: 0.08 },
      ],
      fr
    );
    site.pages.forEach((page, index) => {
      let path = page.finalUrl;
      try {
        path = new URL(page.finalUrl).pathname;
      } catch {
        /* keep the raw URL */
      }
      row(ctx, [
        { value: String(index + 1), width: 0.05, align: "right" },
        { value: path, width: 0.46 },
        { value: String(page.status), width: 0.08, align: "right" },
        {
          value: page.measured
            ? page.findings === undefined
              ? fr
                ? "sans détail"
                : "no detail"
              : fr
                ? "mesurée"
                : "measured"
            : fr
              ? "non mesurée"
              : "not measured",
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

  // ------------------------------------------------------------- findings
  addPage(ctx, { section: fr ? "3. Constats" : "3. Findings" });
  heading(ctx, fr ? "3. Constats, causes et correctifs" : "3. Findings, causes and fixes", 1);
  const grouped = ["fail", "clean", "flow", "world", "exit", "offense"].map((module) => ({
    module,
    findings: result.findings.filter((finding) => finding.module === module),
  }));
  for (const group of grouped) {
    if (group.findings.length === 0) continue;
    heading(ctx, group.module.toUpperCase(), 2);
    for (const finding of group.findings) {
      ensure(ctx, 72);
      const control = controls[`${finding.module}:${finding.id}`];
      const label = `[${statusLabel(finding.status, fr).toUpperCase()}] ${control?.title ?? finding.id}`;
      text(ctx, label, { size: 9.5, font: ctx.bold, color: statusColor(finding.status) });
      text(ctx, `${finding.id} · ${finding.status}`, { size: 7.5, color: MUTED, lineHeight: 10 });
      text(ctx, `${fr ? "Observé" : "Observed"} : ${finding.observed}`, { size: 8.3 });
      text(ctx, `${fr ? "Pourquoi" : "Why"} : ${finding.why}`, { size: 8.3, color: MUTED });
      if (control) {
        text(ctx, `${fr ? "Correctif" : "Fix"} : ${control.fix}`, { size: 8, color: GREEN });
        text(ctx, `${fr ? "Vérifier" : "Verify"} : ${control.verify}`, { size: 8, color: MUTED });
      }
      ctx.y -= 4;
    }
  }
  if (result.findings.length === 0) {
    text(ctx, fr ? "Aucun constat enregistré." : "No findings recorded.", {
      size: 9,
      color: MUTED,
    });
  }

  // --------------------------------------------------------------- method
  addPage(ctx, { section: fr ? "4. Méthode" : "4. Method" });
  heading(ctx, fr ? "4. Méthode, couverture et limites" : "4. Method, coverage and limits", 1);
  for (const paragraph of fr
    ? [
        "Le rapport est construit à partir du résultat stocké du scan. Chaque page listée a été demandée par le crawl ; une page mesurée est passée au jeu de contrôles. Une page découverte mais non mesurée est nommée comme telle.",
        "Les contrôles sont exécutés par six lectures indépendantes : FAIL (sécurité et défauts), CLEAN (qualité de l'interface), FLOW (parcours et transactions), WORLD (internationalisation), EXIT (portabilité des données) et OFFENSE (surface d'attaque). Un contrôle qui ne peut pas être jugé porte un avertissement et sa raison ; il n'est jamais compté comme réussi.",
        "Les limites sont explicites : une application monopage dont le navigateur ne rend pas le DOM, un formulaire de connexion qui exige un second facteur, un CAPTCHA, ou un accès refusé par le site ne peuvent pas être mesurés par ce scan. Le rapport le dit au lieu de deviner.",
        "La hiérarchie des URL est déduite des adresses réellement découvertes. Elle ne représente pas l'arborescence des fichiers du serveur, qui n'est pas publique et que le scan ne prétend pas connaître.",
        "Les exports Markdown et JSON contiennent les mêmes données ; le PDF est un rendu de ce même résultat, sans recalcul.",
      ]
    : [
        "The report is built from the stored scan result. Every listed page was requested by the crawl; a measured page went through the control set. A discovered but unmeasured page is named as such.",
        "Controls run as six independent readings: FAIL (security and defects), CLEAN (interface quality), FLOW (journeys and transactions), WORLD (internationalisation), EXIT (data portability) and OFFENSE (attack surface). A control that cannot be judged gets a warning and its reason; it is never counted as passed.",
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
          PASS: "Le contrôle a été exécuté et le site respecte la règle.",
          WARN: "Le contrôle a été exécuté et un risque modéré a été observé.",
          FAIL: "Le contrôle a été exécuté et la règle n'est pas respectée.",
          IGNORÉ:
            "Le contrôle n'a pas pu être jugé. La raison est donnée ; ce n'est pas un succès.",
          MESURÉE: "La page est passée au jeu de contrôles.",
          "NON MESURÉE": "La page a été découverte mais n'a pas été mesurée.",
        }
      : {
          PASS: "The control ran and the site satisfies the rule.",
          WARN: "The control ran and a moderate risk was observed.",
          FAIL: "The control ran and the rule is not satisfied.",
          SKIPPED: "The control could not be judged. The reason is given; this is not a pass.",
          MEASURED: "The page went through the control set.",
          "NOT MEASURED": "The page was discovered but was not measured.",
        }
  )) {
    ensure(ctx, 20);
    text(ctx, `${term} - ${definition}`, { size: 8.2, color: MUTED });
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
    page.drawText(`PROOFCORE · ${result.url}`, {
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

  const bytes = await doc.save();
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

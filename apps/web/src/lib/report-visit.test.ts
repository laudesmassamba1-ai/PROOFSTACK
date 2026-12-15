import { inflateSync } from "node:zlib";
import { CONTROLS } from "@proofcore/core";
import { PDFDocument, PDFRawStream } from "pdf-lib";
import { describe, expect, it } from "vitest";
import type { ControlCopy } from "../pages/app/Scan.js";
import { buildPdfReport } from "./pdf-report.js";
import {
  buildReportHtml,
  buildReportJson,
  buildReportMarkdown,
  type ScanResultLike,
} from "./report-export.js";
import { WHOLE_SITE } from "./report-visit.js";

/** Every export says what the browser did, what it did not do, and why. */
const copy = (module: string, id: string, title: string): [string, ControlCopy] => [
  `${module}:${id}`,
  {
    id,
    module,
    title,
    objective: `${title}, objectif.`,
    consequence: `${title}, conséquence.`,
    fix: `${title}, correctif.`,
    verify: `${title}, preuve.`,
    fixes: [],
    complexity: "low",
    risk: "low",
  } as ControlCopy,
];
const controls = Object.fromEntries([
  copy("clean", "visit_contrast", "Contraste lu"),
  copy("clean", "visit_zoom", "Page agrandie"),
  copy("clean", "broken_links", "Liens cassés du site"),
  copy("exit", "visit_copy", "Copie du texte"),
]);

const scan: ScanResultLike = {
  id: "aud_visit",
  url: "https://example.com/",
  finalUrl: "https://example.com/",
  status: 200,
  bytes: 42_000,
  durationMs: 122,
  totalDurationMs: 20_400,
  scannedAt: "2026-12-14T08:00:00.000Z",
  clientRendered: false,
  findings: [
    {
      module: "clean",
      id: "visit_contrast",
      status: "FAIL",
      observed: '1 of 9 texts are too pale: "Dès 25 €" 2.1:1',
      why: "Pale text disappears in sunlight.",
    },
    {
      module: "clean",
      id: "visit_zoom",
      status: "SKIPPED",
      observed: "not done: the time planned for the visit had run out",
      why: "Not measured.",
    },
  ],
  modules: [
    {
      module: "clean",
      passed: 0,
      warnings: 0,
      failed: 1,
      skipped: 1,
      score: 40,
      verdict: "warnings",
    },
  ],
  visit: {
    ran: true,
    reason: "time budget reached",
    plannedBy: "rules",
    durationMs: 20_000,
    steps: [
      {
        id: "visit:contrast",
        status: "done",
        label: { fr: "Lit chaque texte sur son fond", en: "Reads each text on its background" },
        detail: { fr: "9 textes mesurés", en: "9 texts measured" },
      },
    ],
  },
  score: { score: 40, coverage: 0.93, provisional: true },
};

/** The words drawn in a PDF, in order. The standard fonts write them as WinAnsi hex. */
async function pdfWords(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const decoder = new TextDecoder("windows-1252");
  let words = "";
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue;
    let content = "";
    try {
      content = inflateSync(object.contents).toString("latin1");
    } catch {
      continue;
    }
    for (const match of content.matchAll(/<([0-9A-F]+)> Tj/g)) {
      words += `${decoder.decode(Buffer.from(match[1] ?? "", "hex"))} `;
    }
  }
  return words;
}

const formats = {
  Markdown: async (fr: boolean, of = scan) => buildReportMarkdown(of, controls, fr),
  HTML: async (fr: boolean, of = scan) =>
    buildReportHtml(of, controls, fr).replaceAll("&#39;", "'").replaceAll("&quot;", '"'),
  PDF: async (fr: boolean, of = scan) => pdfWords(await buildPdfReport(of, controls, fr)),
};

describe("what the visitor did, in each export", () => {
  for (const [format, build] of Object.entries(formats)) {
    it(`${format}: tells the visit and the reason of each control not done, in French`, async () => {
      const text = await build(true);
      expect(text).toContain("Ce que le visiteur a fait");
      expect(text).toContain("Lit chaque texte sur son fond");
      expect(text).toContain("9 textes mesurés");
      expect(text).toContain("le temps prévu était écoulé");
      expect(text).toContain("20,4 s");
      expect(text).toContain("1 texte trop pâle sur 9");
      expect(text.toLowerCase()).toContain("non fait : le temps prévu pour la visite était écoulé");
      expect(text).toContain("Module non choisi pour ce scan.");
      expect(text).toContain("Demande la lecture du site entier ; ce scan a lu une page.");
      // No raw English from the engine in a French document.
      expect(text).not.toMatch(/too pale|run out|Not measured|\bwarnings\b|time budget/);
    });

    it(`${format}: says it in English too`, async () => {
      const text = await build(false);
      expect(text).toContain("What the visitor did");
      expect(text).toContain("Module not chosen for this scan.");
      expect(text).toContain("20.4 s");
      expect(text).not.toMatch(/Sommaire|Module non choisi|visiteur/);
    });

    it(`${format}: says why there was no visit`, async () => {
      const visit = { ...scan.visit, ran: false, reason: "no browser on this deployment" };
      const text = await build(true, { ...scan, visit: { ...visit, steps: [] } } as typeof scan);
      expect(text).toContain("aucun navigateur n'était disponible");
    });
  }

  it("JSON: keeps the visit whole, and a reason in both languages", () => {
    const report = JSON.parse(buildReportJson(scan, controls));
    expect(report.visit).toEqual(scan.visit);
    expect(report.run.totalDurationMs).toBe(20_400);
    const of = (id: string) =>
      report.diagnostics.find((entry: { id: string }) => entry.id === id).notRun;
    expect(of("visit_contrast")).toBeNull();
    expect(of("visit_zoom").fr).toMatch(/^non fait/);
    expect(of("visit_copy")).toEqual({
      fr: "Module non choisi pour ce scan.",
      en: "Module not chosen for this scan.",
    });
  });

  it("prints the coverage as a share of a hundred", () => {
    expect(buildReportMarkdown(scan, controls, true)).toContain("couverture 93 %");
  });

  it("PDF: keeps the euro sign, the accents and French quotes", async () => {
    expect(await formats.PDF(true)).toContain("« Dès 25 € » 2,1:1");
  });

  it("PDF: numbers its chapters without a gap, with or without the site", async () => {
    const words = await formats.PDF(true);
    for (const title of ["1. Synthèse", "2. Ce que", "3. Constats", "4. Ce qui", "5. Méthode"]) {
      expect(words).toContain(title);
    }
  });

  it("names the whole-site controls by ids that the catalogue knows", () => {
    const known = new Set(CONTROLS.map((control) => control.id));
    expect([...WHOLE_SITE].filter((id) => !known.has(id))).toEqual([]);
  });
});

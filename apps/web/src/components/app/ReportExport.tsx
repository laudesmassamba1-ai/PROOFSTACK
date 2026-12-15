/**
 * The export row on a scan result: PDF (the print document), Markdown (for the
 * repository or the ticket) and JSON (the machine truth). Every format is built
 * from the same stored result — no number is recomputed or invented.
 */
import { Download, FileDown, FileJson, FileText, Printer } from "lucide-react";
import { useState } from "react";
import {
  buildReportJson,
  buildReportMarkdown,
  downloadText,
  openPrintReport,
  reportFileStem,
  type ScanResultLike,
} from "../../lib/report-export.js";
import type { ControlCopy } from "../../pages/app/Scan.js";

export function ReportExport({
  scan,
  controls,
  fr,
}: {
  scan: ScanResultLike;
  controls: Record<string, ControlCopy>;
  fr: boolean;
}) {
  const [done, setDone] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const stem = reportFileStem(scan);
  const flash = (what: string): void => {
    setDone(what);
    window.setTimeout(() => setDone(null), 2200);
  };

  return (
    <fieldset className="scan-export" aria-label={fr ? "Exporter le rapport" : "Export report"}>
      <button
        type="button"
        className="app-btn app-btn-primary"
        disabled={pdfBusy}
        onClick={async () => {
          setPdfBusy(true);
          setPdfError(null);
          try {
            const { downloadPdfReport } = await import("../../lib/pdf-report.js");
            await downloadPdfReport(scan, controls, fr);
            flash("pdf");
          } catch (error) {
            setPdfError(error instanceof Error ? error.message : String(error));
          } finally {
            setPdfBusy(false);
          }
        }}
      >
        <FileDown size={13} aria-hidden />{" "}
        {pdfBusy
          ? fr
            ? "Génération du PDF…"
            : "Generating PDF…"
          : fr
            ? "Télécharger le PDF"
            : "Download PDF"}
      </button>
      <button
        type="button"
        className="app-btn app-btn-ghost"
        onClick={() => {
          openPrintReport(scan, controls, fr);
          flash("html");
        }}
      >
        <Printer size={13} aria-hidden /> {fr ? "HTML imprimable" : "Printable HTML"}
      </button>
      <button
        type="button"
        className="app-btn app-btn-ghost"
        onClick={() => {
          downloadText(
            `${stem}.md`,
            buildReportMarkdown(scan, controls, fr),
            "text/markdown;charset=utf-8"
          );
          flash("md");
        }}
      >
        <FileText size={13} aria-hidden /> Markdown
      </button>
      <button
        type="button"
        className="app-btn app-btn-ghost"
        onClick={() => {
          downloadText(
            `${stem}.json`,
            buildReportJson(scan, controls),
            "application/json;charset=utf-8"
          );
          flash("json");
        }}
      >
        <FileJson size={13} aria-hidden /> JSON
      </button>
      <span className="scan-export-hint" aria-live="polite">
        {pdfError ? (
          <span role="alert">
            {fr ? "PDF impossible : " : "PDF failed: "}
            {pdfError}
          </span>
        ) : done ? (
          <>
            <Download size={12} aria-hidden />{" "}
            {done === "pdf"
              ? `${stem}.pdf`
              : done === "html"
                ? fr
                  ? "HTML téléchargé · Imprimer → PDF"
                  : "HTML downloaded · Print → PDF"
                : `${stem}.${done}`}
          </>
        ) : fr ? (
          "Constats, visite du navigateur et contrôles non faits, avec leur raison"
        ) : (
          "Findings, the browser visit, and the checks not done, each with its reason"
        )}
      </span>
    </fieldset>
  );
}

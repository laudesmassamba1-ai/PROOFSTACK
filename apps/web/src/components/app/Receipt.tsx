import {
  type Invoice,
  OPERATOR,
  type ReceiptRow,
  receiptBarcode,
  receiptRows,
} from "@proofcore/contracts";
import { Download, Printer } from "lucide-react";
import { useI18n } from "../../i18n/index.js";
import { Mark, Wordmark } from "../brand/Logo.js";
import "../../styles/receipt.css";

/**
 * The till receipt, on paper.
 *
 * It comes out of the slot once, when a payment has just been confirmed (`printing`). Opened
 * again later from the list it is simply there: the motion means "this was just printed".
 * Printing the page prints the ticket alone, at its real width.
 */
export function Receipt({ invoice, printing = false }: { invoice: Invoice; printing?: boolean }) {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const rows = receiptRows(invoice, { operator: OPERATOR, locale: fr ? "fr" : "en" });
  const code = receiptBarcode(invoice.number);
  const pdf = `/api/v1/billing/invoices/${invoice.id}/receipt.pdf?workspaceId=${encodeURIComponent(invoice.workspaceId)}&locale=${fr ? "fr" : "en"}`;
  return (
    <div className="till">
      <div className="till-slot" aria-hidden />
      <div className="till-window">
        <article
          className="till-paper"
          data-printing={printing || undefined}
          aria-label={fr ? `Reçu ${invoice.number}` : `Receipt ${invoice.number}`}
        >
          <div className="till-brand">
            <Mark size={52} />
            <Wordmark size={19} />
          </div>
          {rows.slice(1).map((row, index) => (
            // The first row is the name, drawn above. The rows never move: their place is their identity.
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed order
            <Row key={index} row={row} />
          ))}
          {code ? (
            <svg
              className="till-code"
              viewBox={`0 0 ${code.width} 40`}
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {code.bars.map((bar) => (
                <rect key={bar.x} x={bar.x} y={0} width={bar.width} height={40} />
              ))}
            </svg>
          ) : null}
          <p className="till-number">{invoice.number}</p>
        </article>
      </div>
      <div className="till-actions">
        <a className="app-btn app-btn-primary" href={pdf} download={`${invoice.number}.pdf`}>
          <Download size={16} aria-hidden /> {fr ? "Télécharger le PDF" : "Download the PDF"}
        </a>
        <button type="button" className="app-btn" onClick={() => window.print()}>
          <Printer size={16} aria-hidden /> {fr ? "Imprimer" : "Print"}
        </button>
      </div>
    </div>
  );
}

function Row({ row }: { row: ReceiptRow }) {
  if (row.kind === "rule") return <hr />;
  if ("left" in row) {
    return (
      <p className="till-pair" data-total={row.kind === "total" || undefined}>
        <span>{row.left}</span>
        <span>{row.right}</span>
      </p>
    );
  }
  return (
    <p className="till-center" data-kind={row.kind}>
      {row.text}
    </p>
  );
}

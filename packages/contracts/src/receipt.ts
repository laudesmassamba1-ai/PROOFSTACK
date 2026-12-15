import type { Invoice } from "./billing.js";
import type { Operator } from "./operator.js";

/**
 * The till receipt of a payment, once for every place that shows it: the screen, the PDF,
 * the print-out and the e-mail. Four drawings of one document would end up disagreeing
 * about an amount.
 *
 * It is a receipt, not a tax invoice, and it says so. A demonstration payment says that no
 * money was taken, at the top and at the bottom.
 */
export type ReceiptRow =
  | { kind: "title" | "center" | "strong"; text: string }
  | { kind: "pair" | "total"; left: string; right: string }
  | { kind: "rule" };

export const RECEIPT_COLUMNS = 42;

export function receiptRows(
  invoice: Invoice,
  options: { operator: Operator; locale: "fr" | "en" }
): ReceiptRow[] {
  const { operator, locale } = options;
  const fr = locale === "fr";
  const tag = fr ? "fr-FR" : "en-GB";
  // Receipts issued before this flag existed all came from the demonstration provider.
  const test = invoice.test ?? true;
  const date = (value: string) =>
    new Intl.DateTimeFormat(tag, { dateStyle: "short", timeZone: "UTC" }).format(new Date(value));
  const time = new Intl.DateTimeFormat(tag, { timeStyle: "short", timeZone: "UTC" }).format(
    new Date(invoice.issuedAt)
  );
  const money = (amount: { currency: string; minor: string }) => {
    const format = new Intl.NumberFormat(tag, { style: "currency", currency: amount.currency });
    const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
    return format.format(Number(amount.minor) / 10 ** digits);
  };
  const center = (text: string): ReceiptRow => ({ kind: "center", text });
  const pair = (left: string, right: string): ReceiptRow => ({ kind: "pair", left, right });
  const demo: ReceiptRow[] = test
    ? [
        { kind: "strong", text: fr ? "*** DÉMONSTRATION ***" : "*** DEMONSTRATION ***" },
        center(fr ? "Aucun argent n'a été débité" : "No money was taken"),
      ]
    : [];
  const seller =
    operator.status === "registered"
      ? [operator.legalName, operator.legalForm, operator.registrationNumber]
      : [
          fr ? `Édité par ${operator.tradeName}` : `By ${operator.tradeName}`,
          operator.responsiblePerson,
        ];

  return [
    { kind: "title", text: "PROOFCORE" },
    ...[...seller, operator.address, operator.country]
      .filter((line): line is string => Boolean(line))
      .map(center),
    center("proofcore.online"),
    center(operator.contactEmail),
    { kind: "rule" },
    ...demo,
    ...(test ? [{ kind: "rule" } as const] : []),
    pair(fr ? "Reçu" : "Receipt", invoice.number),
    pair("Date", `${date(invoice.issuedAt)} ${time} UTC`),
    pair("Client", invoice.customer.name),
    pair("", invoice.customer.email),
    { kind: "rule" },
    ...invoice.lines.flatMap((line) => [
      // The stored line is in English ("PROOFCORE Developer — monthly period").
      center(
        line.description
          .replace(/ — monthly period$/, fr ? ", un mois" : ", one month")
          .replace(/ — yearly period$/, fr ? ", un an" : ", one year")
      ),
      pair(`${line.quantity} x ${money(line.unitAmount)}`, money(line.totalAmount)),
    ]),
    pair(fr ? "Du" : "From", date(invoice.periodStart)),
    pair(fr ? "Au" : "To", date(invoice.periodEnd)),
    { kind: "rule" },
    pair(fr ? "Sous-total" : "Subtotal", money(invoice.subtotal)),
    { kind: "total", left: "TOTAL", right: money(invoice.total) },
    pair(
      fr ? "Réglé par" : "Paid through",
      test ? (fr ? "démonstration" : "demonstration") : "SasPay"
    ),
    // The demonstration provider packs its whole state in its reference: nothing to quote.
    ...(invoice.providerReference && !test
      ? [
          center(fr ? "Référence du paiement" : "Payment reference"),
          center(invoice.providerReference),
        ]
      : []),
    { kind: "rule" },
    {
      kind: "strong",
      text: test
        ? fr
          ? "PAIEMENT SIMULÉ"
          : "SIMULATED PAYMENT"
        : invoice.status === "REFUNDED"
          ? fr
            ? "REMBOURSÉ"
            : "REFUNDED"
          : fr
            ? "PAYÉ"
            : "PAID",
    },
    center(fr ? "Aucun renouvellement automatique" : "No automatic renewal"),
    center(fr ? "Reçu de paiement, pas une facture fiscale" : "Payment receipt, not a tax invoice"),
    center(fr ? "Merci de votre confiance" : "Thank you"),
  ];
}

/** Cut on spaces; a word longer than the paper is cut where the paper ends. */
function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    let rest = word;
    if (line && line.length + 1 + rest.length > width) {
      lines.push(line);
      line = "";
    }
    while (rest.length > width) {
      lines.push(rest.slice(0, width));
      rest = rest.slice(width);
    }
    line = line ? `${line} ${rest}` : rest;
  }
  return [...lines, line];
}

function rowLines(row: ReceiptRow): { text: string; bold: boolean }[] {
  const width = RECEIPT_COLUMNS;
  if (row.kind === "rule") return [{ text: "-".repeat(width), bold: false }];
  if ("left" in row) {
    const left = plain(row.left);
    const right = plain(row.right);
    const bold = row.kind === "total";
    if (left.length + right.length < width) {
      return [{ text: left + right.padStart(width - left.length), bold }];
    }
    return [
      { text: left, bold },
      ...wrap(right, width).map((line) => ({ text: line.padStart(width), bold })),
    ];
  }
  return wrap(plain(row.text), width).map((line) => ({
    text: " ".repeat(Math.floor((width - line.length) / 2)) + line,
    bold: row.kind !== "center",
  }));
}

/** Intl uses narrow spaces a till font does not have. */
function plain(text: string): string {
  return text.replace(/[   ]/g, " ").replace(/[\r\n]+/g, " ");
}

export function receiptText(rows: ReceiptRow[]): string {
  return rows
    .flatMap(rowLines)
    .map((line) => line.text.trimEnd())
    .join("\n");
}

/** Code 39: only the characters a receipt number uses. `w` is a wide element. */
const CODE39: Record<string, string> = {
  "0": "nnnwwnwnn",
  "1": "wnnwnnnnw",
  "2": "nnwwnnnnw",
  "3": "wnwwnnnnn",
  "4": "nnnwwnnnw",
  "5": "wnnwwnnnn",
  "6": "nnwwwnnnn",
  "7": "nnnwnnwnw",
  "8": "wnnwnnwnn",
  "9": "nnwwnnwnn",
  A: "wnnnnwnnw",
  B: "nnwnnwnnw",
  C: "wnwnnwnnn",
  D: "nnnnwwnnw",
  E: "wnnnwwnnn",
  F: "nnwnwwnnn",
  P: "nnwnwnnwn",
  R: "wnnnnnwwn",
  S: "nnwnnnwwn",
  "-": "nwnnnnwnw",
  "*": "nwnnwnwnn",
};

/** Black bars of the receipt number, in units of the thinnest bar. Null if it cannot be coded. */
export function receiptBarcode(
  number: string
): { width: number; bars: { x: number; width: number }[] } | null {
  const bars: { x: number; width: number }[] = [];
  let x = 0;
  for (const character of `*${number.toUpperCase()}*`) {
    const pattern = CODE39[character];
    if (!pattern) return null;
    for (const [index, size] of [...pattern].entries()) {
      const width = size === "w" ? 2 : 1;
      if (index % 2 === 0) bars.push({ x, width });
      x += width;
    }
    x += 1;
  }
  return { width: x - 1, bars };
}

/** Characters outside Latin-1 that the PDF's WinAnsi encoding still has. */
const WIN_ANSI: Record<string, number> = {
  "€": 0x80,
  "…": 0x85,
  Œ: 0x8c,
  "‘": 0x91,
  "’": 0x92,
  "“": 0x93,
  "”": 0x94,
  "–": 0x96,
  "—": 0x97,
  œ: 0x9c,
};

function pdfString(text: string): string {
  return [...text]
    .map((character) => {
      const code = WIN_ANSI[character] ?? character.codePointAt(0) ?? 63;
      const byte = code <= 0xff ? code : 63;
      return byte < 32 || byte > 126 || "()\\".includes(character)
        ? `\\${byte.toString(8).padStart(3, "0")}`
        : character;
    })
    .join("");
}

/**
 * The receipt as a one-page PDF on 80 mm till paper. The standard Courier fonts are part of
 * every reader, so the file needs no library and no embedded font.
 */
export function receiptPdf(rows: ReceiptRow[], number: string): Uint8Array {
  const width = 226.77;
  const size = 8;
  const leading = 11;
  const left = (width - RECEIPT_COLUMNS * size * 0.6) / 2;
  const lines = rows.flatMap(rowLines);
  const code = receiptBarcode(number);
  const height = 36 + lines.length * leading + (code ? 52 : 0) + 16;

  let y = height - 30;
  const content: string[] = ["0 g", "BT", `${leading} TL`, `${left.toFixed(2)} ${y.toFixed(2)} Td`];
  for (const line of lines) {
    content.push(`/${line.bold ? "B" : "R"} ${size} Tf (${pdfString(line.text)}) Tj T*`);
    y -= leading;
  }
  content.push("ET");
  if (code) {
    const unit = (width - 2 * left) / code.width;
    for (const bar of code.bars) {
      content.push(
        `${(left + bar.x * unit).toFixed(3)} ${(y - 36).toFixed(2)} ${(bar.width * unit).toFixed(3)} 36 re`
      );
    }
    content.push("f");
  }
  const stream = content.join("\n");
  const font = (name: string) =>
    `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents 4 0 R /Resources << /Font << /R 5 0 R /B 6 0 R >> >> >>`,
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    font("Courier"),
    font("Courier-Bold"),
    `<< /Title (${pdfString(`PROOFCORE ${number}`)}) /Producer (PROOFCORE) >>`,
  ];
  let file = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = file.length;
    file += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const start = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) file += `${String(offset).padStart(10, "0")} 00000 n \n`;
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  // Every character is ASCII by construction, so one character is one byte.
  return new TextEncoder().encode(file);
}

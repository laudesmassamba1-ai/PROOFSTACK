import { describe, expect, it } from "vitest";
import {
  type Invoice,
  OPERATOR,
  RECEIPT_COLUMNS,
  receiptBarcode,
  receiptPdf,
  receiptRows,
  receiptText,
} from "../src/index.js";

const invoice: Invoice = {
  id: "inv",
  number: "PC-R-20261215-ABCDEF09",
  workspaceId: "ws",
  providerReference: "c9a17e2c-4b1a-4f0e-9c3d-2a1b3c4d5e6f-and-a-very-long-tail",
  status: "PAID",
  currency: "XOF",
  subtotal: { currency: "XOF", minor: "5900" },
  total: { currency: "XOF", minor: "5900" },
  lines: [
    {
      description: "PROOFCORE Developer — monthly period",
      quantity: 1,
      unitAmount: { currency: "XOF", minor: "5900" },
      totalAmount: { currency: "XOF", minor: "5900" },
    },
  ],
  issuedAt: "2026-12-15T10:00:00.000Z",
  periodStart: "2026-12-15T10:00:00.000Z",
  periodEnd: "2027-01-15T10:00:00.000Z",
  customer: { name: "Awa (Boutique) \\ Œuvre", email: "awa@example.com" },
  documentKind: "RECEIPT",
  test: false,
};
const rows = (change: Partial<Invoice> = {}) =>
  receiptRows({ ...invoice, ...change }, { operator: OPERATOR, locale: "fr" });

describe("till receipt", () => {
  it("fits the paper and states seller, number, total and status", () => {
    const text = receiptText(rows());
    for (const line of text.split("\n")) expect(line.length).toBeLessThanOrEqual(RECEIPT_COLUMNS);
    expect(text).toContain("KICHUB");
    expect(text).toContain(invoice.number);
    expect(text).toMatch(/TOTAL +5 900 F/);
    expect(text).toContain("PROOFCORE Developer, un mois");
    expect(text).toContain("PAYÉ");
    expect(text).not.toContain("DÉMONSTRATION");
  });

  it("never lets a simulated or undated-flag payment pass for a real one", () => {
    for (const test of [true, undefined]) {
      const text = receiptText(rows({ test }));
      expect(text).toContain("Aucun argent n'a été débité");
      expect(text).toContain("PAIEMENT SIMULÉ");
      expect(text).not.toContain("PAYÉ");
    }
  });

  it("writes a PDF whose cross-reference table points at its objects", () => {
    const file = new TextDecoder().decode(receiptPdf(rows(), invoice.number));
    const start = Number(/startxref\n(\d+)/.exec(file)?.[1]);
    expect(file.slice(start, start + 4)).toBe("xref");
    const offsets = [...file.slice(start).matchAll(/^(\d{10}) 00000 n/gm)].map((m) => Number(m[1]));
    for (const [index, offset] of offsets.entries()) {
      expect(file.slice(offset).startsWith(`${index + 1} 0 obj`)).toBe(true);
    }
    expect(file).toContain("\\050Boutique\\051");
  });

  it("codes the number as Code 39 bars, and refuses what it cannot code", () => {
    // 24 characters of 9 elements, 3 wide: 12 units each, plus a gap between two.
    expect(receiptBarcode(invoice.number)?.width).toBe(24 * 12 + 23);
    expect(receiptBarcode("é")).toBeNull();
  });
});

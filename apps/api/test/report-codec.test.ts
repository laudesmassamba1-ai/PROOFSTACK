import { describe, expect, it } from "vitest";
import { decodeReport, encodeReport } from "../src/report-codec.js";

function bigReport(rows: number) {
  return {
    id: "run_1",
    moduleRuns: Array.from({ length: rows }, (_, index) => ({
      module: "fail",
      status: "WARN",
      cases: Array.from({ length: 8 }, (_, caseIndex) => ({
        id: `fail:c${index}-${caseIndex}`,
        name: "CLEAN / lang",
        status: "WARNING",
        description: "The control exists to measure the same fact on every scan.",
        evidence: { observed: "lang=fr", expected: "lang=fr" },
      })),
    })),
  };
}

describe("report payload codec", () => {
  it("round-trips a large report and stores it compressed", async () => {
    const report = bigReport(40);
    const plain = JSON.stringify(report);
    const encoded = await encodeReport(report);
    expect(encoded.startsWith("gz1:")).toBe(true);
    expect(encoded.length).toBeLessThan(plain.length);
    expect(JSON.parse(await decodeReport(encoded))).toEqual(report);
  });

  it("keeps a payload plain when gzip would make it larger", async () => {
    const report = { ok: true };
    const encoded = await encodeReport(report);
    expect(encoded).toBe(JSON.stringify(report));
  });

  it("reads a legacy row written before compression", async () => {
    const legacy = JSON.stringify({ id: "run_old", findings: [] });
    expect(await decodeReport(legacy)).toBe(legacy);
  });
});

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The motion rules of docs/design/DA.md that a machine can check. */
const folder = new URL("./", import.meta.url);
const sheets = readdirSync(folder)
  .filter((name) => name.endsWith(".css"))
  .map((name) => ({
    name,
    css: readFileSync(new URL(name, folder), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""),
  }));

function offenders(pattern: RegExp): string[] {
  return sheets.flatMap(({ name, css }) =>
    (css.match(/(?:transition|animation)(?:-[a-z-]+)?\s*:[^;}]*/g) ?? [])
      .filter((declaration) => pattern.test(declaration))
      .map((declaration) => `${name}: ${declaration.replace(/\s+/g, " ")}`)
  );
}

describe("motion", () => {
  it("names the properties it moves", () => {
    expect(offenders(/^transition(-property)?\s*:\s*all\b/)).toEqual([]);
  });

  it("never starts slowly", () => {
    expect(offenders(/ease-in(?!-out)\b/)).toEqual([]);
  });

  it("does not animate the layout", () => {
    expect(
      offenders(/^transition[^:]*:(.*[\s,])?(width|height|max-height|margin|padding|top|left)\s/s)
    ).toEqual([]);
  });
});

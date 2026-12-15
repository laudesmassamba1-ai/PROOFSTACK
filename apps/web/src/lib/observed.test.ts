import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { frenchObservation, isRawValue, observedText } from "./observed.js";
import { verdictOf } from "./publicScan.js";

/**
 * Every sentence the engine can write must exist in French.
 *
 * A list kept by hand would only cover what someone remembered, which is how "meta viewport
 * missing" reached a French report. This test reads the engine's source instead: it finds the
 * `observed` argument of each finding, follows its branches, and puts a number where the
 * engine puts a measurement.
 */
const root = fileURLToPath(new URL("../../../../packages/", import.meta.url));
/** Each file, with the place of `observed` in the calls that record a finding. */
const SOURCES: Record<string, Record<string, number>> = {
  "core/src/page-scan.ts": { finding: 3, seen: 3 },
  "core/src/visit.ts": { add: 3 },
  "core/src/site-scan.ts": { push: 3 },
  "modules/clean/src/checks.ts": { finding: 2 },
  "modules/clean/src/images.ts": { finding: 2 },
  "modules/fail/src/checks.ts": { finding: 2 },
  "modules/offense/src/probes.ts": { finding: 2 },
};

const MEASURE = "3";

function sentences(file: string, calls: Record<string, number>): Set<string> {
  const source = ts.createSourceFile(
    file,
    readFileSync(root + file, "utf8"),
    ts.ScriptTarget.Latest,
    true
  );
  const constants = new Map<string, ts.Expression>();
  const visitConstants = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      if (!constants.has(node.name.text)) constants.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, visitConstants);
  };
  visitConstants(source);

  const read = (node: ts.Expression, depth = 0): string[] => {
    if (depth > 12) return [MEASURE];
    const next = (child: ts.Expression) => read(child, depth + 1);
    if (ts.isParenthesizedExpression(node)) return next(node.expression);
    if (ts.isStringLiteralLike(node)) return [node.text];
    if (ts.isConditionalExpression(node)) return [...next(node.whenTrue), ...next(node.whenFalse)];
    if (ts.isBinaryExpression(node) && /^(\?\?|\|\|)$/.test(node.operatorToken.getText())) {
      return [...next(node.left), ...next(node.right)];
    }
    if (ts.isTemplateExpression(node)) {
      return node.templateSpans.reduce(
        (texts, span) =>
          texts.flatMap((text) =>
            [...new Set(next(span.expression))].map((value) => text + value + span.literal.text)
          ),
        [node.head.text]
      );
    }
    if (ts.isIdentifier(node)) {
      const value = constants.get(node.text);
      return value ? next(value) : [MEASURE];
    }
    if (ts.isCallExpression(node) && node.expression.getText() === "plural") {
      return node.arguments.slice(1).flatMap(next);
    }
    return [MEASURE];
  };

  const found = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const place = calls[node.expression.text];
      const argument = place === undefined ? undefined : node.arguments[place];
      if (argument) for (const text of read(argument)) found.add(text);
    }
    // `said` and `JOURNEY_CONTROL` hold sentences in tables rather than in the call.
    if (ts.isPropertyAssignment(node) && /^(none)$/.test(node.name.getText())) {
      if (ts.isStringLiteralLike(node.initializer)) found.add(node.initializer.text);
    }
    if (ts.isArrayLiteralExpression(node) && node.elements.length === 2) {
      const [status, text] = node.elements;
      if (status && text && /^"(PASS|WARN|FAIL|SKIPPED)"$/.test(status.getText())) {
        for (const value of read(text)) found.add(value);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  // A bare measurement (a header value, a title) has no words of ours to translate.
  return new Set([...found].filter((text) => /[a-z]{2}/i.test(text) && !isRawValue(text)));
}

describe("what the engine saw, in French", () => {
  for (const [file, calls] of Object.entries(SOURCES)) {
    it(`has a sentence for each observation of ${file}`, () => {
      const all = [...sentences(file, calls)];
      expect(all.length).toBeGreaterThan(5);
      expect(all.filter((text) => frenchObservation(text) === null)).toEqual([]);
    });
  }

  it("leaves no plural in brackets, in either language", () => {
    const all = Object.entries(SOURCES).flatMap(([file, calls]) => [...sentences(file, calls)]);
    for (const text of all) {
      expect(observedText(text, "fr"), text).not.toMatch(/\(s\)|\(e\)/);
      expect(observedText(text, "en"), text).not.toContain("(s)");
    }
  });

  it("agrees each word with its number", () => {
    expect(observedText("1 generic link text", "fr")).toMatch(/^1 lien au texte vague/);
    expect(observedText("13 http:// resource(s)", "fr")).toBe("13 ressources chargées en http");
    expect(
      observedText("all 7 image(s) have an empty or missing alt: nothing describes them", "fr")
    ).toBe("aucune des 7 images n'a de description");
    expect(observedText("5 cookies; missing SameSite, HttpOnly", "fr")).toBe(
      "5 cookies, il manque : SameSite, HttpOnly"
    );
    expect(observedText("1 named link(s)", "en")).toBe("1 named link");
    expect(observedText("2 route(s) and 1 third-party host(s) read from 3 bundle(s)", "en")).toBe(
      "2 routes and 1 third-party host read from 3 bundles"
    );
  });

  it("does not show a masked address as if it were a file name", () => {
    const old = "2 of the page's own files do not load: [path]";
    expect(observedText(old, "fr")).toBe("2 fichiers du site ne se chargent pas");
    expect(observedText(old.replace("[path]", "app.js"), "fr")).toBe(
      "2 fichiers du site ne se chargent pas, dont app.js"
    );
  });

  it("calls a check that did not look 'not tested', never a warning", () => {
    for (const observed of [
      "image URLs were not probed by this run",
      "15 active probe(s) not sent: no ownership proof",
    ]) {
      expect(verdictOf({ status: "WARN", observed })).toBe("untested");
    }
    expect(verdictOf({ status: "WARN", observed: "2 of 3 unlabelled" })).toBe("warn");
  });
});

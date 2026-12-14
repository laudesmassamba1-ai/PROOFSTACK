import { describe, expect, it } from "vitest";
import { ALL_MODULES, MODULE_COPY, parseModules, scanPath } from "./modules.js";

describe("module selection in the address", () => {
  it("keeps known modules once and drops the rest", () => {
    expect(parseModules("fail,nope,fail,clean")).toEqual(["fail", "clean"]);
    expect(parseModules(null)).toEqual([]);
  });

  it("names the modules in the scan path only when some are chosen", () => {
    expect(scanPath("https://a.example/")).toBe("/app/start?target=https%3A%2F%2Fa.example%2F");
    expect(scanPath("https://a.example/", ["fail"])).toContain("modules=fail");
  });

  it("never promises on a page scan what only another tool does", () => {
    for (const module of ALL_MODULES) {
      expect(MODULE_COPY[module].body.fr).not.toMatch(/réimport|compare|Cotonou|jusqu'au bout/);
    }
  });
});

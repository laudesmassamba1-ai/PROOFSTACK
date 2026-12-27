import { validateConfig } from "@proofcore/contracts";
import { expect, it } from "vitest";
import { buildProjectConfig } from "../src/project-config.js";
import type { ProjectRecord } from "../src/store/app-store.js";

/** What the first scan of an address creates. */
const scanned = {
  name: "exemple.fr",
  baseUrl: "https://exemple.fr",
  environment: "production",
  enabledModules: ["fail", "clean", "offense"],
} as unknown as ProjectRecord;

it("opens the settings of a scanned site without a warning its owner did not cause", () => {
  const config = buildProjectConfig(scanned, null);
  expect(validateConfig(config)).toEqual([]);
  expect(config.enabledModules).toEqual(["fail", "clean", "offense"]);
});

it("runs the checks the owner switched on, and only those", () => {
  const { modules, allowDestructiveProduction } = buildProjectConfig(scanned, null);
  const config = buildProjectConfig(scanned, {
    modules: { ...modules, flow: { ...modules.flow, enabled: true } },
    allowDestructiveProduction,
    savedAt: "2026-12-27T00:00:00.000Z",
  });
  expect(config.enabledModules).toEqual(["flow", "fail", "clean", "offense"]);
  expect(validateConfig(config)).toEqual([]);
});

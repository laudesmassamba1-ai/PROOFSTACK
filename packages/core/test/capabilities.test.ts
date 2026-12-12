import { describe, expect, it } from "vitest";
import {
  ANALYSIS_PROFILES,
  CAPABILITIES,
  capabilityById,
  controlFor,
  modulesForTargetType,
  planAnalysis,
  profileById,
} from "../src/index.js";

describe("capability registry", () => {
  it("has unique ids and a complete description for every entry", () => {
    const ids = CAPABILITIES.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entry of CAPABILITIES) {
      expect(entry.goal.length).toBeGreaterThan(10);
      expect(entry.fr.title.length).toBeGreaterThan(2);
      expect(entry.fr.description.length).toBeGreaterThan(20);
      expect(entry.en.description.length).toBeGreaterThan(20);
      expect(entry.expectedResult.length).toBeGreaterThan(10);
      expect(entry.proof.description.length).toBeGreaterThan(5);
      expect(entry.limits.length).toBeGreaterThan(0);
      expect(entry.permissions.length).toBeGreaterThan(0);
      expect(entry.version).toBe("1");
    }
  });

  it("only names controls that the control registry actually has", () => {
    for (const entry of CAPABILITIES) {
      for (const controlId of entry.controls) {
        // A capability that advertises a control nobody can report would be a promise
        // the engine cannot keep.
        expect(controlFor(entry.module, controlId), `${entry.id} → ${controlId}`).toBeDefined();
      }
    }
  });

  it("only depends on capabilities that exist", () => {
    for (const entry of CAPABILITIES) {
      for (const dependency of entry.dependencies) {
        expect(capabilityById(dependency), `${entry.id} depends on ${dependency}`).toBeDefined();
      }
    }
  });

  it("builds profiles from real capabilities and modules", () => {
    for (const profile of ANALYSIS_PROFILES) {
      expect(profileById(profile.id)?.id).toBe(profile.id);
      for (const capability of profile.capabilities) {
        const found = capabilityById(capability);
        expect(found, `${profile.id} → ${capability}`).toBeDefined();
        expect(profile.modules).toContain(found?.module);
      }
    }
  });
});

describe("analysis planning", () => {
  it("accepts the modules that apply to a page", () => {
    const plan = planAnalysis({
      targetType: "PAGE",
      requestedModules: ["world", "flow", "fail"],
      surface: "WEB",
    });
    expect(plan.applicableModules).toEqual(["world", "flow", "fail"]);
    expect(plan.unavailable).toHaveLength(0);
    expect(plan.capabilities).toContain("page.flow");
  });

  it("refuses a module with a reason instead of running nothing", () => {
    const plan = planAnalysis({ targetType: "PROJECT", requestedModules: ["flow"] });
    expect(plan.applicableModules).toEqual([]);
    expect(plan.unavailable).toHaveLength(1);
    expect(plan.unavailable[0]?.module).toBe("flow");
    expect(plan.unavailable[0]?.reason).toContain("PROJECT");
  });

  it("refuses an unknown module by name", () => {
    const plan = planAnalysis({ targetType: "PAGE", requestedModules: ["telepathy"] });
    expect(plan.unavailable[0]?.reason).toContain("registre");
  });

  it("knows which modules a target type can offer", () => {
    expect(modulesForTargetType("PROJECT")).toContain("clean");
    expect(modulesForTargetType("API")).toContain("fail");
    expect(modulesForTargetType("LOCAL_ENVIRONMENT")).toEqual(["clean"]);
  });
});

/**
 * Every module the engine runs must be plannable.
 *
 * A module that exists but has no capability cannot be scheduled by `planAnalysis`: it
 * runs on a scan and never appears in a plan, so the product cannot promise it. OFFENSE
 * is deliberately two capabilities — the passive read and the gated probes — and both
 * must be present.
 */
describe("every engine module is plannable", () => {
  const ENGINE_MODULES = ["world", "flow", "exit", "fail", "clean", "offense"] as const;

  it("declares at least one capability per module", () => {
    for (const module of ENGINE_MODULES) {
      const found = CAPABILITIES.filter((capability) => capability.module === module);
      expect(found.length, `no capability declares module ${module}`).toBeGreaterThan(0);
    }
  });

  it("splits OFFENSE into a passive read and a gated active half", () => {
    const offense = CAPABILITIES.filter((capability) => capability.module === "offense");
    expect(offense.length).toBeGreaterThanOrEqual(2);
    // The passive half runs anywhere; the active half must declare the analysis
    // permission, which is what the ownership gate keys off.
    const permissions = offense.flatMap((capability) => capability.permissions);
    expect(permissions).toContain("read");
    expect(permissions).toContain("analysis");
  });

  it("names the controls OFFENSE actually produces", () => {
    const controls = new Set(
      CAPABILITIES.filter((capability) => capability.module === "offense").flatMap(
        (capability) => capability.controls
      )
    );
    for (const id of [
      "api_surface_read",
      "privileged_routes",
      "third_party_surface",
      "build_fingerprint",
      "build_env_in_html",
    ]) {
      expect(controls, `OFFENSE does not declare the control ${id}`).toContain(id);
    }
  });
});

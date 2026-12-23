import { describe, expect, it } from "vitest";
import { PLANS } from "../src/plans.js";

/**
 * A plan promises only what the product can do.
 *
 * `github_integration` is declared in the entitlement set and printed in the pricing
 * table, but nothing in the repository reads it: there is no GitHub app, no sync job,
 * no repository link. A promise on the price list that no code keeps is the one kind
 * of bug a customer notices after paying, so these tests fail until either the feature
 * exists (then the first test is deleted, deliberately) or the promise is removed.
 */

/** Files that would have to exist for "GitHub sync" to mean anything. */
const GITHUB_SYNC_READERS = [
  "apps/api/src/github-sync.ts",
  "apps/api/src/routes/github.ts",
  "packages/adapters/github/src/index.ts",
];

async function exists(relative: string): Promise<boolean> {
  const { access } = await import("node:fs/promises");
  const { fileURLToPath } = await import("node:url");
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  try {
    await access(`${root}/${relative}`);
    return true;
  } catch {
    return false;
  }
}

describe("plan promises match the product", () => {
  it("does not advertise GitHub sync while no GitHub sync exists", async () => {
    const implemented = (await Promise.all(GITHUB_SYNC_READERS.map(exists))).some(Boolean);
    if (implemented) return; // The feature landed: the promise is now honest.

    // No plan description may sell it — the pricing table and the plan card both read
    // these strings, and the Developer tier is the one that spelled it out.
    for (const plan of PLANS) {
      expect(plan.description.toLowerCase()).not.toContain("github");
    }
  });

  it("no plan grants an entitlement that no code enforces", async () => {
    // The entitlement stays declared so the pricing table keeps one row per capability;
    // this test only fails if a plan starts *granting* it again before it is built.
    const implemented = (await Promise.all(GITHUB_SYNC_READERS.map(exists))).some(Boolean);
    if (implemented) return;

    for (const plan of PLANS) {
      expect(plan.entitlements.github_integration).toBe(false);
    }
  });
});

import { expect, it } from "vitest";
import { bootstrap } from "./harness.js";

/**
 * "Mon espace" is a name thousands of people will type. Numbering the addresses stopped at
 * fifty: from the fifty-first on, sign-up answered 500 to everyone who chose that name.
 */
it("keeps accepting a workspace name that many people already chose", async () => {
  const h = await bootstrap();
  const { userId } = await h.signUp("nom.commun@example.test");
  const slugs = new Set<string>();
  for (let turn = 0; turn < 70; turn += 1) {
    const created = await h.services.store.createWorkspace({
      name: "Mon espace",
      userId,
    });
    slugs.add(created.slug);
  }
  expect(slugs.size).toBe(70);
  // The first ones stay readable.
  expect(slugs.has("mon-espace")).toBe(true);
  expect(slugs.has("mon-espace-2")).toBe(true);
});

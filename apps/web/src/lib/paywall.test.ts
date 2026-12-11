import { describe, expect, it } from "vitest";
import { paywallCopy, paywallOffer } from "./paywall.js";

/**
 * The paywall's two failure modes are opposite and both expensive.
 *
 * Asking for money when nothing is actually blocked (a 401, a network drop, a gate that
 * fired with an unlimited quota) destroys trust in every other message the product
 * shows. Staying silent when a real limit is reached leaves the person stuck on an
 * English server sentence with a "Retry" button that cannot work. Each case below pins
 * one of those two.
 */

const apiError = (code: string, details?: unknown) => ({ code, message: "server text", details });

/** The offer must exist; failing here is clearer than a non-null assertion. */
function mustOffer(error: unknown) {
  const offer = paywallOffer(error);
  if (!offer) throw new Error("expected a paywall offer");
  return offer;
}

describe("paywallOffer: what is NOT a paywall", () => {
  it("ignores an error with no code at all", () => {
    expect(paywallOffer(new Error("network down"))).toBeNull();
    expect(paywallOffer(null)).toBeNull();
    expect(paywallOffer(undefined)).toBeNull();
    expect(paywallOffer("quota_exhausted")).toBeNull();
  });

  it("ignores codes that are not about a plan", () => {
    // A paywall on an authentication failure would be both wrong and insulting.
    expect(paywallOffer(apiError("not_authenticated"))).toBeNull();
    expect(paywallOffer(apiError("invalid_credentials"))).toBeNull();
    expect(paywallOffer(apiError("network_error"))).toBeNull();
    expect(paywallOffer(apiError("ai_not_configured"))).toBeNull();
  });

  it("refuses to sell against an unlimited quota", () => {
    // -1 is the catalogue's "unlimited". A gate firing there is an upstream bug; asking
    // for money would charge for a limit that does not exist.
    const offer = paywallOffer(apiError("quota_exhausted", { limit: -1, used: 40 }));
    expect(offer).toBeNull();
  });
});

describe("paywallOffer: what IS a paywall", () => {
  it("reads the counters and the required plan the server sent", () => {
    const offer = paywallOffer(
      apiError("quota_exhausted", { limit: 5, used: 5, remaining: 0, requiredPlanKey: "developer" })
    );
    expect(offer).not.toBeNull();
    expect(offer?.used).toBe(5);
    expect(offer?.limit).toBe(5);
    expect(offer?.remaining).toBe(0);
    expect(offer?.requiredPlanKey).toBe("developer");
    expect(offer?.locked).toBe(false);
  });

  it("keeps the offer when the server sent no required plan", () => {
    // The limit is still real; only the suggestion is missing. Dropping the whole offer
    // would leave the person stuck for want of a plan key.
    const offer = paywallOffer(apiError("project_limit_reached", { limit: 1, used: 1 }));
    expect(offer).not.toBeNull();
    expect(offer?.requiredPlanKey).toBeNull();
  });

  it("treats a locked capability as locked, not as an exhausted counter", () => {
    const offer = paywallOffer(apiError("plan_required"));
    expect(offer?.locked).toBe(true);
    expect(offer?.used).toBeNull();
  });

  it("survives details that are absent or the wrong shape", () => {
    const offer = paywallOffer(apiError("quota_exhausted"));
    expect(offer).not.toBeNull();
    expect(offer?.used).toBeNull();
    expect(offer?.limit).toBeNull();
    expect(offer?.requiredPlanKey).toBeNull();
  });

  it("ignores a non-numeric limit instead of rendering NaN", () => {
    const offer = paywallOffer(apiError("quota_exhausted", { limit: "5", used: "5" }));
    expect(offer?.limit).toBeNull();
    expect(offer?.used).toBeNull();
  });
});

describe("paywallCopy", () => {
  // Already an offer: `paywallOffer` must not be applied twice.
  const exhausted = mustOffer(
    apiError("quota_exhausted", { limit: 5, used: 5, requiredPlanKey: "developer" })
  );

  it("states the real figures when the server sent them", () => {
    const copy = paywallCopy(exhausted, true);
    expect(copy.figures).toBe("5 / 5");
    expect(copy.body).toContain("5 / 5");
    expect(copy.body).toContain("Rien n'est supprimé");
  });

  it("does not invent figures when the server sent none", () => {
    const bare = mustOffer(apiError("quota_exhausted"));
    const copy = paywallCopy(bare, true);
    expect(copy.figures).toBeNull();
    expect(copy.body).not.toMatch(/\d+ \/ \d+/);
    expect(copy.body).toContain("a atteint sa limite");
  });

  it("speaks English when asked, and French when asked", () => {
    expect(paywallCopy(exhausted, false).title).toBe("You've reached the limit");
    expect(paywallCopy(exhausted, true).title).toBe("Vous avez atteint la limite");
  });

  it("describes a locked capability without pretending a counter ran out", () => {
    const locked = mustOffer(apiError("plan_required"));
    const copy = paywallCopy(locked, true);
    expect(copy.title).toContain("forfait");
    expect(copy.body).toContain("une seule page");
    expect(copy.figures).toBeNull();
  });
});

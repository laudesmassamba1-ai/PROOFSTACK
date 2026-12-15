import { describe, expect, it } from "vitest";
import { type SitePage, splitShared } from "./sitePages.js";

const finding = (id: string, observed = "absent") => ({
  module: "security",
  id,
  status: "FAIL" as const,
  observed,
});
const page = (url: string, findings: SitePage["findings"], measured = true): SitePage => ({
  url,
  status: 200,
  measured,
  findings,
});

describe("what every page shares", () => {
  it("is said once, and each page keeps only its own problems", () => {
    const { shared, own } = splitShared([
      page("/a", [finding("hsts"), finding("alt", "1 image")]),
      page("/b", [finding("hsts"), finding("alt", "2 images")]),
      page("/c", [], false),
    ]);
    expect(shared.map((item) => item.id)).toEqual(["hsts"]);
    // The same control with another observation is another problem: nothing is merged away.
    expect(own.get("/a")?.map((item) => item.observed)).toEqual(["1 image"]);
    expect(own.get("/b")?.map((item) => item.observed)).toEqual(["2 images"]);
  });

  it("does not turn the problems of a single page into problems of the site", () => {
    const { shared, own } = splitShared([page("/a", [finding("hsts")])]);
    expect(shared).toEqual([]);
    expect(own.get("/a")).toHaveLength(1);
  });
});

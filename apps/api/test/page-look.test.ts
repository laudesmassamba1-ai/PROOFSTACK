import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { findChromium } from "@proofcore/adapter-browser";
import { type PageRenderer, withRendererSession } from "@proofcore/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localRenderer } from "../src/local-renderer.js";
import { sitePhase } from "../src/routes/audits.js";

/** The picture of a crawled page goes back to the person who asked: it must never show
 * something their own browser could not reach, such as an address inside the server. */
let hasChromium = true;
try {
  findChromium({});
} catch {
  hasChromium = false;
}

type Looker = Required<Pick<PageRenderer, "look">>;

let hits = 0;
const server = createServer((_request, response) => {
  hits += 1;
  response.writeHead(200, { "content-type": "text/html" });
  response.end("<!doctype html><title>Inside</title><h1>Inside</h1>");
});
let base = "";
beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
afterAll(() => new Promise<void>((resolve) => void server.close(() => resolve())));

describe.skipIf(!hasChromium)("a picture of each page", () => {
  it("shows the page when the run allows its address", async () => {
    const view = await withRendererSession(localRenderer, (renderer) =>
      (renderer as Looker).look({ url: base, allowPrivate: true })
    );
    expect(view?.url).toBe(base);
    expect(view?.picture).toMatch(/^data:image\/jpeg;base64,.{500,}/);
  }, 60_000);

  it("never reaches a private address otherwise", async () => {
    hits = 0;
    const view = await withRendererSession(localRenderer, (renderer) =>
      (renderer as Looker).look({ url: base })
    ).catch((error: unknown) => error);
    expect(hits).toBe(0);
    // Refused, not photographed: whatever came back carries no picture of the page.
    expect(JSON.stringify(view ?? null)).not.toContain("data:image");
  }, 60_000);
});

describe("the phases of a whole-site scan", () => {
  it("says a refused sign-in is refused, and what is read instead", () => {
    expect(sitePhase({ step: "login", ok: false })).toMatchObject({
      id: "login",
      status: "failed",
      detail: expect.stringContaining("pages publiques"),
    });
  });

  it("is finished only when every page is checked", () => {
    const at = (done: number) => sitePhase({ step: "measure", done, total: 3 })?.status;
    expect([at(1), at(2), at(3)]).toEqual(["running", "running", "done"]);
  });
});

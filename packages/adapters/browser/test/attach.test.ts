import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findChromium } from "../src/discovery.js";
import { BrowserManager, browsers } from "../src/manager.js";

/**
 * Attaching to a tab that already exists.
 *
 * This is the desktop's native browser contract: the assistant joins the person's page
 * instead of opening a second one, and closing its handle detaches without closing the tab.
 * The test uses this machine's Chromium; without one it skips rather than pretending.
 */
let hasChromium = true;
try {
  findChromium({});
} catch {
  hasChromium = false;
}

describe.skipIf(!hasChromium)("attached pages", () => {
  let origin = "";
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(`<!doctype html><html><head><title>Attach fixture</title></head><body>
      <h1>Attach fixture</h1><p id="out">alive</p>
    </body></html>`);
  });

  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    origin = `http://127.0.0.1:${address.port}/`;
  });

  afterAll(async () => {
    await browsers.dispose().catch(() => undefined);
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }, 30_000);

  it("attaches to an existing target and detaches without closing it", async () => {
    const opened = await browsers.open({ url: origin, width: 800, height: 600 });
    try {
      const engine = await browsers.engine();
      const endpoint = new URL(engine.wsUrl);
      const http = `http://${endpoint.host}`;
      const manager = new BrowserManager();
      try {
        const attached = await manager.attach({ endpoint: http, matchUrl: origin });
        const state = await attached.page.state();
        expect(state.url).toBe(origin);
        expect(state.title).toBe("Attach fixture");
        await manager.close(attached.id);
      } finally {
        await manager.dispose();
      }
      // The person's tab is still there after the assistant detached.
      const still = await opened.page.state();
      expect(still.title).toBe("Attach fixture");
    } finally {
      await browsers.close(opened.id);
    }
  }, 90_000);
});

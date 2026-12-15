import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { browsers, findChromium } from "@proofcore/adapter-browser";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLocalBrowserAgent } from "../src/local-browser-agent.js";

/** One server, many people: what one signs in to must never be open for the next. */
const chromium = await Promise.resolve(findChromium()).catch(() => null);

describe.skipIf(!chromium)("the driven browser on a shared server", () => {
  let server: Server;
  let url = "";
  beforeAll(async () => {
    server = createServer((request, response) => {
      const known = (request.headers.cookie ?? "").includes("sid=ada");
      response.setHeader("content-type", "text/html");
      if (request.url === "/enter") response.setHeader("set-cookie", "sid=ada; Path=/");
      response.end(`<title>${known ? "Welcome Ada" : "Please sign in"}</title><p>page</p>`);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await browsers.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("keeps each person's cookies to themselves", async () => {
    const agent = createLocalBrowserAgent();
    const ada = await agent.open({ userId: "ada", workspaceId: "a", url: `${url}/enter` });
    const back = await agent.act({
      userId: "ada",
      sessionId: ada.sessionId,
      action: { kind: "navigate", url: `${url}/` },
    });
    expect(back.title).toBe("Welcome Ada");
    const bob = await agent.open({ userId: "bob", workspaceId: "b", url: `${url}/` });
    expect(bob.title).toBe("Please sign in");
    await expect(agent.read({ userId: "bob", sessionId: ada.sessionId })).rejects.toThrow();
    await agent.close({ userId: "ada", sessionId: ada.sessionId });
    await agent.close({ userId: "bob", sessionId: bob.sessionId });
  }, 60_000);
});

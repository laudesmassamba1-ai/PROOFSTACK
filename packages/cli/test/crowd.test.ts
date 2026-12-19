import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readAccounts, runCrowd, siteToken } from "../src/crowd.js";

describe("proofcore crowd", () => {
  const home = mkdtempSync(join(tmpdir(), "crowd-"));
  const server = createServer((request, response) => {
    if (request.url === "/login" && request.method === "POST") {
      request.resume();
      request.on("end", () =>
        response
          .writeHead(302, { location: "/me", "set-cookie": `sid=${Math.random()}; Path=/` })
          .end()
      );
      return;
    }
    if (request.url === "/login") {
      return response
        .writeHead(200, { "content-type": "text/html" })
        .end(
          '<form method="post" action="/login"><input type="email" name="e"><input type="password" name="p"></form>'
        );
    }
    if (!/sid=/.test(request.headers.cookie ?? ""))
      return response.writeHead(302, { location: "/login" }).end();
    response.end("<p>Account</p><a href=/logout>Log out</a>");
  });
  let url = "";
  beforeAll(async () => {
    process.env.PROOFCORE_CONFIG_HOME = home;
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  });
  afterAll(() => server.close());

  it("reads accounts from a CSV file, header and comments skipped", () => {
    const list = [
      ...readAccounts("email,password\n# test\na@x.io,one,with,commas\n\nb@x.io;two\n"),
    ];
    expect(list).toEqual([
      { email: "a@x.io", password: "one,with,commas" },
      { email: "b@x.io", password: "two" },
    ]);
  });

  it("signs the accounts of a file in, on this machine's server", async () => {
    const file = join(home, "accounts.csv");
    writeFileSync(file, Array.from({ length: 40 }, (_, i) => `u${i}@x.io,pw`).join("\n"));
    const result = await runCrowd({ url, accountsFile: file, loginPage: "/login", pages: ["/me"] });
    expect(result).toMatchObject({ ok: true, report: { signedInTogether: 40, mixUps: [] } });
  });

  it("gives a remote site a token only this machine can make", async () => {
    const token = await siteToken("https://example.com");
    expect(token).toMatch(/^pc-crowd-[0-9a-f]{32}$/);
    expect(await siteToken("https://example.org")).not.toBe(token);
    process.env.PROOFCORE_CONFIG_HOME = mkdtempSync(join(tmpdir(), "crowd-other-"));
    expect(await siteToken("https://example.com")).not.toBe(token);
    process.env.PROOFCORE_CONFIG_HOME = home;
  });
});

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createApp } from "../src/app.js";

import { migrate } from "../src/db/d1.js";
import { migrationFiles, NodeSqliteDatabase } from "../src/db/node-sqlite.js";
import { privateSite } from "./private-site.js";

/**
 * The API as end-to-end tests run it: the real server, plus one address the suite owns.
 *
 * An end-to-end scan needs the API to reach a page, and the interesting assertions are
 * about what the product then does with the answer. Pointing the suite at a real website
 * would make every run depend on the internet, on that site's availability and on its
 * content — which is how a green suite starts failing for reasons nobody in this
 * repository caused.
 *
 * So this entrypoint serves `fixtures/site/` on `/__fixture/`, and a scripted model on
 * `/__model/` for the deployments that run a managed provider. Nothing else changes, and
 * production runs `src/node.ts`, which has no such route. Two consequences to keep in
 * mind:
 *
 *  - the fixture is a localhost address, so the run sets `ALLOW_PRIVATE_SCANS`; the
 *    refusal of private addresses keeps its unit coverage on the production path;
 *  - the page is deliberately imperfect (no `lang`, no `viewport`, no `h1`), because the
 *    assertions are about the product reacting to real findings.
 */
const FIXTURE_ORIGIN = process.env.E2E_FIXTURE_ORIGIN ?? "http://localhost:8788/__fixture/";
const MODEL_ORIGIN = process.env.E2E_MODEL_ORIGIN ?? "http://localhost:8788/__model/v1";
const ROOT = fileURLToPath(new URL("./fixtures/site/", import.meta.url));

/** The reading a model returns, worded like the real answers the product has to lay out. */
const SCRIPTED_READING = [
  "## What the scan shows",
  "The page opens with no language declaration: screen readers fall back to the wrong voice.",
  "",
  "## The three problems, in order",
  "1. **No language declared** — `clean:html_lang` : no `lang` on `<html>`.",
  "2. **No viewport** — `clean:viewport` : the layout does not adapt to a phone.",
  "3. **No main heading** — `clean:headings` : 0 `h1` and 2 other headings.",
  "",
  "## What the scan could not measure",
  "- `clean:image_alt_quality` : no usable image.",
].join("\n");

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  png: "image/png",
  css: "text/css; charset=utf-8",
  xml: "application/xml; charset=utf-8",
};

async function fixture(pathname: string): Promise<Response | null> {
  const relative = pathname.replace(/^\/+/, "").split("?")[0] ?? "";
  const name = relative === "" || relative.endsWith("/") ? `${relative}index.html` : relative;
  // No traversal: the suite serves three flat files, not a filesystem.
  if (name.includes("..")) return null;
  try {
    const body = await readFile(`${ROOT}${name}`);
    const extension = name.split(".").pop() ?? "txt";
    return new Response(body, {
      headers: { "content-type": TYPES[extension] ?? "application/octet-stream" },
    });
  } catch {
    return null;
  }
}

/**
 * The model, scripted.
 *
 * The review passes and the reading are part of what the suite checks, and a real model
 * cannot answer twice the same way — nor can its key live in this repository. This is the
 * far end of the same wire the deployment calls, with the same OpenAI-compatible shape.
 */
function scriptedModel(): Response {
  return Response.json({
    id: "e2e",
    choices: [
      {
        index: 0,
        message: { role: "assistant", content: SCRIPTED_READING },
        finish_reason: "stop",
      },
    ],
    usage: { prompt_tokens: 1200, completion_tokens: 260 },
  });
}

const db = NodeSqliteDatabase.open(process.env.DATA_PATH ?? ":memory:");
await migrate(db, migrationFiles());
const { app, services } = createApp({ db });
// The suite measures documents by default: a browser visit takes half a minute per scan.
// `E2E_BROWSER=true` runs the product as a person gets it, gestures included.
if (process.env.E2E_BROWSER === "true") {
  services.renderer = (await import("../src/local-renderer.js")).localRenderer;
}
const port = Number(process.env.PORT ?? 8788);

serve(
  {
    port,
    hostname: "127.0.0.1",
    fetch: async (request) => {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/__fixture/")) {
        const served = await fixture(url.pathname.slice("/__fixture/".length));
        if (served) return served;
        // A missing file answers like a site that lost a page, not like our bug.
        return new Response("not found", { status: 404 });
      }
      if (url.pathname.startsWith("/__private/")) return privateSite(request);
      if (url.pathname.startsWith("/__model/")) return scriptedModel();
      return app.fetch(request);
    },
  },
  () =>
    console.log(
      `[api] e2e server on http://127.0.0.1:${port} — fixture ${FIXTURE_ORIGIN}, model ${MODEL_ORIGIN}`
    )
);

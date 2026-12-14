import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { browsers, launchBrowser } from "@proofcore/adapter-browser";
import {
  rulesPlan,
  runVisit,
  SCAN_MODULES,
  type ScanModule,
  scanPage,
  type VisitControl,
  type VisitStep,
  withRendererSession,
} from "@proofcore/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localRenderer } from "../src/local-renderer.js";
import { type PuppeteerPage, puppeteerVisitPage } from "../src/worker-visit.js";

/**
 * The visit, on a real Chromium, against two versions of the same shop.
 *
 * One works; in the other each gesture meets the defect it exists to find. A control that
 * passes on both, or fails on both, would be worth nothing.
 */
const writes: string[] = [];
const cookiesSeen: string[] = [];

const shell = (body: string, head = "") =>
  `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Boutique</title><meta name="viewport" content="width=device-width,initial-scale=1">${head}</head><body>${body}</body></html>`;

const PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

const GOOD = shell(
  `<header><button id="m" aria-label="Menu" aria-expanded="false" style="width:48px;height:48px">☰</button>
   <nav id="n"><a href="/tarifs">Nos tarifs</a> <a href="/contact">Contact</a> <a href="/en">English</a></nav></header>
   <main><h1>Boutique</h1><p>${"Un texte assez long pour être copié par un visiteur. ".repeat(6)}</p>
   <img src="${PIXEL}" alt="" width="40" height="40">
   <label>Nom <input name="nom"></label>
   <a href="/panier">Acheter maintenant</a></main>
   <script>m.onclick=()=>{n.classList.toggle('on');m.setAttribute('aria-expanded',n.classList.contains('on'))}</script>`,
  `<style>@media(max-width:600px){#n{display:none}#n.on{display:grid;gap:30px}}a{display:inline-block;padding:14px}input{height:44px}</style>`
);

const BAD = shell(
  `<header><button id="m" aria-label="Menu" style="width:48px;height:48px">☰</button><nav id="n"><a href="/nulle-part">Nos tarifs</a></nav></header>
   <main style="user-select:none"><h1>Boutique</h1><p>${"Un texte assez long pour être copié par un visiteur. ".repeat(6)}</p>
   <img src="/absente.png" alt="" width="40" height="40">
   <div id="large" style="width:900px;height:20px;background:#ccc"></div>
   <label>Nom <input name="nom" oninput="this.value=this.value.replace(/[^a-zA-Z ]/g,'')"></label>
   <button type="button">Acheter maintenant</button>
   <button type="button" onclick="fetch('/ecrire',{method:'POST',body:'x'})">S'inscrire</button>
   <a href="/compte/supprimer">Supprimer mon compte</a></main>
   <script>localStorage.setItem('jeton','eyJhbGciOi.eyJzdWIiOiIx.c2lnbmF0dXJl');setTimeout(()=>{boutonAbsent.click()},50)</script>`,
  `<style>@media(max-width:600px){#n{display:none}}*:focus{outline:none}a:focus,button:focus,input:focus{outline:none!important;box-shadow:none!important}</style>`
);

const server = createServer((request, response) => {
  if (request.method !== "GET") writes.push(`${request.method} ${request.url}`);
  const html = (body: string, status = 200, headers = {}) => {
    response.writeHead(status, { "content-type": "text/html; charset=utf-8", ...headers });
    response.end(body);
  };
  switch (request.url) {
    case "/bonne":
      return html(GOOD);
    case "/mauvaise":
      return html(BAD);
    case "/session":
      cookiesSeen.push(request.headers.cookie ?? "");
      return html(shell("<main><h1>Session</h1></main>"), 200, {
        "set-cookie": "client=A; Path=/",
      });
    case "/tarifs":
    case "/contact":
    case "/panier":
      return html(shell(`<h1>Page ${request.url}</h1>`).replace("Boutique", `Page ${request.url}`));
    case "/en":
      return html(
        shell("<h1>Shop</h1>").replace('lang="fr"', 'lang="en"').replace("Boutique", "Shop")
      );
    case "/compte/supprimer":
      writes.push("GET /compte/supprimer");
      return html(shell("<h1>Compte supprimé</h1>"));
    default:
      return html("introuvable", 404);
  }
});

let origin = "";
beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await browsers.dispose();
  server.close();
});

async function visit(
  path: string,
  modules?: ScanModule[],
  extra: NonNullable<Parameters<typeof scanPage>[1]>["visit"] = {}
) {
  const result = await withRendererSession(localRenderer, (renderer) =>
    scanPage(`${origin}${path}`, {
      allowPrivate: true,
      ...(renderer ? { renderer } : {}),
      ...(modules ? { modules } : {}),
      visit: extra,
    })
  );
  const of = (id: string) => {
    const found = result.findings.find((item) => item.id === id);
    return found ? `${found.status} ${found.observed}` : "absent";
  };
  return { result, of };
}

describe("visiting a page like a person", () => {
  it("passes a shop that works, one gesture per module", async () => {
    const steps: VisitStep[] = [];
    const devices = new Set<string>();
    const { result, of } = await visit("/bonne", undefined, {
      onStep: (step) => void steps.push(step),
      onView: (view) => {
        expect(view.picture).toMatch(/^data:image\/jpeg;base64,/);
        devices.add(view.device);
      },
    });
    expect(result.visit?.ran).toBe(true);
    expect(result.visit?.plannedBy).toBe("rules");
    expect(of("visit_errors")).toMatch(/^PASS/);
    expect(of("visit_images")).toMatch(/^PASS 1 images/);
    expect(of("visit_keyboard")).toMatch(/^PASS/);
    expect(of("visit_phone")).toMatch(/^PASS/);
    expect(of("visit_menu")).toMatch(/^PASS the menu opens and shows 3 more links/);
    expect(of("visit_input")).toMatch(/^PASS/);
    expect(of("visit_journeys")).toMatch(/^PASS 2 journeys/);
    expect(of("visit_exit_path")).toMatch(/^PASS/);
    expect(of("visit_language")).toMatch(/^PASS/);
    expect(of("visit_copy")).toMatch(/^PASS/);
    expect(of("visit_storage")).toMatch(/^PASS/);
    expect([...devices].sort()).toEqual(["desktop", "phone"]);
    // Each step is announced before it is concluded: the live view shows work, not a replay.
    const keyboard = steps.filter((step) => step.id === "visit:keyboard");
    expect(keyboard.map((step) => step.status)).toEqual(["running", "done"]);
  }, 120_000);

  it("finds each planted defect, and neither sends nor deletes anything", async () => {
    writes.length = 0;
    const { of } = await visit("/mauvaise");
    expect(of("visit_errors")).toMatch(/^FAIL .*boutonAbsent/);
    expect(of("visit_images")).toMatch(/^FAIL 1 of 1 images do not display: absente\.png/);
    expect(of("visit_keyboard")).toMatch(/^WARN/);
    expect(of("visit_phone")).toMatch(/^FAIL .*div#large/);
    expect(of("visit_menu")).toMatch(/^FAIL/);
    expect(of("visit_input")).toMatch(/^FAIL/);
    expect(of("visit_journeys")).toMatch(/^FAIL 2 of 3 journeys fail/);
    expect(of("visit_copy")).toMatch(/^WARN/);
    expect(of("visit_storage")).toMatch(/^WARN .*localStorage:jeton/);
    expect(of("visit_storage")).not.toContain("eyJ");
    expect(writes).toEqual([]);
  }, 120_000);

  it("makes only the gestures of the module that was asked for", async () => {
    const { result } = await visit("/bonne", ["world"]);
    const gestures = result.findings.filter((item) => item.id.startsWith("visit_"));
    expect(gestures.map((item) => item.id).sort()).toEqual(["visit_input", "visit_language"]);
    expect(result.visit?.steps.some((step) => step.id === "visit:phone")).toBe(false);
  }, 60_000);

  it("follows a model's plan, and drops what the plan may not ask for", async () => {
    const { result, of } = await visit("/mauvaise", ["flow"], {
      plan: async ({ controls }) => {
        const at = (text: string) => controls.find((item) => item.text === text)?.index ?? 999;
        // The dangerous control is not even offered to the model.
        expect(at("Supprimer mon compte")).toBe(999);
        const goal = { fr: "Voir le prix", en: "See the price" };
        return [
          { control: at("Nos tarifs"), module: "flow", goal },
          { control: 4_242, module: "flow", goal },
          { control: at("S'inscrire"), module: "exit", goal },
        ];
      },
    });
    expect(result.visit?.plannedBy).toBe("ai");
    expect(of("visit_journeys")).toMatch(/^FAIL 1 of 1 journeys fail: "Nos tarifs"/);
  }, 60_000);

  it("gives the same verdicts through Puppeteer, the way the Worker drives a browser", async () => {
    const puppeteer = (await import("@cloudflare/puppeteer")).default as unknown as {
      connect(options: { browserWSEndpoint: string }): Promise<{
        newPage(): Promise<PuppeteerPage>;
        disconnect(): unknown;
      }>;
    };
    const engine = await launchBrowser({ headless: true });
    writes.length = 0;
    try {
      const browser = await puppeteer.connect({ browserWSEndpoint: engine.wsUrl });
      const page = await puppeteerVisitPage(await browser.newPage(), true);
      const { report, findings } = await runVisit(page, {
        url: `${origin}/mauvaise`,
        modules: new Set(SCAN_MODULES),
      });
      expect(report.ran).toBe(true);
      const verdict = Object.fromEntries(findings.map((item) => [item.id, item.status]));
      expect(verdict).toMatchObject({
        visit_errors: "FAIL",
        visit_images: "FAIL",
        visit_phone: "FAIL",
        visit_menu: "FAIL",
        visit_input: "FAIL",
        visit_journeys: "FAIL",
        visit_storage: "WARN",
      });
      expect(writes).toEqual([]);
      await browser.disconnect();
    } finally {
      await engine.close();
    }
  }, 120_000);

  it("says no gesture was made when there is no browser, instead of passing", async () => {
    const result = await scanPage(`${origin}/bonne`, { allowPrivate: true, visit: {} });
    expect(result.visit).toMatchObject({ ran: false, reason: "no browser on this deployment" });
    expect(result.findings.some((item) => item.id.startsWith("visit_"))).toBe(false);
  });

  it("starts each audit signed out: one customer's session is never the next one's", async () => {
    cookiesSeen.length = 0;
    for (let turn = 0; turn < 2; turn += 1) {
      await withRendererSession(localRenderer, async (renderer) => {
        await renderer?.render({ url: `${origin}/session` });
        await renderer?.render({ url: `${origin}/session` });
      });
    }
    // Within an audit the session holds; the next audit arrives without it.
    expect(cookiesSeen).toEqual(["", "client=A", "", "client=A"]);
  }, 60_000);
});

describe("choosing without a model", () => {
  const at = (index: number, text: string): VisitControl => ({
    index,
    text,
    href: `https://example.com/${index}`,
    role: "link",
  });
  it("reads buttons, not headlines that happen to contain the word", () => {
    const controls = [
      at(0, "I'm leaving the company and planning to support my family"),
      at(1, "Contact"),
      at(2, "Switch to English"),
      at(3, "Se déconnecter"),
    ];
    const plan = rulesPlan(controls, ["flow", "exit", "world"]);
    expect(plan.map((entry) => [entry.module, entry.control])).toEqual([
      ["exit", 1],
      ["world", 2],
    ]);
  });
});

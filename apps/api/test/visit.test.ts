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
import { renderInTab } from "../src/worker-renderer.js";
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

/** Pages with one subject each: the defect a gesture looks for, beside what resembles it. */
const PAGES: Record<string, string> = {
  "/pale": shell(
    `<main><h1>Titre</h1><p>Un texte sombre.</p><p style="color:#bbb">Un texte pâle</p>
     <p style="color:#777;font-size:30px">Un grand titre gris</p>
     <button disabled style="color:#ccc">Désactivé</button>
     <div style="background:linear-gradient(#000,#111)"><p style="color:#eee">Sur un dégradé</p></div>
     <div style="position:relative;height:60px"><img src="${PIXEL}" alt="" style="position:absolute;inset:0;width:100%;height:60px;background:#000"><p style="position:relative;color:#fff">Sur une image</p></div></main>`
  ),
  "/loupe": shell(
    `<main><h1>Loupe</h1><div id="boite" style="height:60px;overflow:hidden"><p>${"Un texte qui remplit sa boite. ".repeat(12)}</p></div>
     <div style="height:20px;overflow:hidden"><p>${"Deja coupe a taille normale. ".repeat(30)}</p></div></main>`
  ),
  "/loupe-large": shell(`<main><h1>Loupe</h1><div id="fixe" style="width:900px">x</div></main>`),
  "/rtl": shell(
    `<main><h1>Sens</h1><div style="position:absolute;left:-400px;width:300px" id="hors">hors champ</div></main>`
  ),
  "/formulaire": shell(
    `<main><form action="/ecrire" method="post"><label>Courriel * <input type="email" name="e" required></label><button>Envoyer</button></form></main>`
  ),
  "/formulaire-muet": shell(
    `<main><form action="/ecrire" method="post"><label>Nom * <input name="n"></label><button>Envoyer</button></form></main>`
  ),
  "/formulaire-bloque": shell(
    `<main><form action="/ecrire" method="post"><label>Nom <input name="n"></label><input name="pays" required style="display:none"><button>Envoyer</button></form></main>`
  ),
  "/formulaire-script": shell(
    `<main><form novalidate onsubmit="fetch('/ecrire',{method:'POST'});return false"><label>Nom * <input name="n"></label><button>Envoyer</button></form></main>`
  ),
  "/piege": shell(
    `<main><h1>Piège</h1><p>${"Du contenu. ".repeat(40)}</p><a href="/tarifs">Nos tarifs</a></main>
     <script>addEventListener('pageshow',()=>{if(sessionStorage.vu)document.querySelector('main').remove();sessionStorage.vu='1'})</script>`
  ),
  "/onglet": shell(
    `<main><h1>Onglet</h1><a href="/tarifs" target="_blank">Nos tarifs</a> <a href="/guide.zip">Télécharger</a> <a href="/membres">Contact</a></main>`
  ),
  "/erreurs": shell(
    `<main><h1>Erreurs</h1></main><script>fetch('/membres');fetch('/api/clients/8841?jeton=secret');</script><script src="/manque.js?jeton=secret"></script>`
  ),
  "/focus-lent": shell(
    `<main><h1>Focus</h1><a href="/tarifs">Un</a> <a href="/contact">Deux</a> <a href="/panier">Trois</a></main>`,
    `<style>a{display:inline-block;padding:14px;transition:background-color .4s;background:#fff}a:focus{outline:none;background:#fd0}</style>`
  ),
  "/menu-boutons": shell(
    `<header><button aria-label="Menu" id="m" style="width:48px;height:48px">M</button><div id="n" hidden style="position:fixed;inset:48px 0 0;background:#fff"><button>Produits</button><button>Services</button></div></header>
     <main><a href="/tarifs">Nos tarifs</a></main><script>m.onclick=()=>{n.hidden=!n.hidden}</script>`
  ),
  "/cases": shell(
    `<main><h1>Cases</h1><label style="display:block;padding:14px"><input type="checkbox"> J'accepte les conditions</label></main>`
  ),
};

const server = createServer((request, response) => {
  if (request.method !== "GET") writes.push(`${request.method} ${request.url}`);
  const html = (body: string, status = 200, headers = {}) => {
    response.writeHead(status, { "content-type": "text/html; charset=utf-8", ...headers });
    response.end(body);
  };
  const page = PAGES[request.url ?? ""];
  if (page) return html(page);
  switch (request.url) {
    case "/guide.zip":
      response.writeHead(200, {
        "content-type": "application/zip",
        "content-disposition": "attachment; filename=guide.zip",
      });
      return response.end("PK");
    case "/membres":
      return html("connexion requise", 401);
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
    expect(of("visit_contrast")).toMatch(/^PASS \d+ texts measured/);
    expect(of("visit_zoom")).toMatch(/^PASS/);
    expect(of("visit_rtl")).toMatch(/^PASS/);
    expect(of("visit_back")).toBe(
      'PASS after "Acheter maintenant", the back button returns to the page'
    );
    expect(of("visit_required")).toMatch(/^SKIPPED no form/);
    expect(result.visit?.durationMs).toBeLessThan(45_000);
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
    expect(gestures.map((item) => item.id).sort()).toEqual([
      "visit_input",
      "visit_language",
      "visit_rtl",
    ]);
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

  it("hands the scanner the document the Worker's browser drew, not a summary of it", async () => {
    const puppeteer = (await import("@cloudflare/puppeteer")).default as unknown as {
      connect(options: { browserWSEndpoint: string }): Promise<{
        newPage(): Promise<PuppeteerPage>;
        disconnect(): unknown;
      }>;
    };
    const engine = await launchBrowser({ headless: true });
    try {
      const browser = await puppeteer.connect({ browserWSEndpoint: engine.wsUrl });
      const view = await renderInTab(await browser.newPage(), `${origin}/bonne`, true);
      expect(view?.html).toMatch(/^<!DOCTYPE html><html lang="fr">/);
      expect(view?.html).toContain("<h1>Boutique</h1>");
      expect(view?.html).toContain('name="viewport"');
      await browser.disconnect();
    } finally {
      await engine.close();
    }
  }, 60_000);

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

describe("a gesture judges its own subject, and nothing that only resembles it", () => {
  const seen = async (path: string, module: ScanModule, id: string) =>
    (await visit(path, [module])).of(id);

  it("measures the text people read, not a disabled button or a text over a picture", async () => {
    const verdict = await seen("/pale", "clean", "visit_contrast");
    expect(verdict).toMatch(/^FAIL 1 of \d+ texts are too pale: "Un texte pâle" 1\.9:1$/);
  }, 60_000);

  it("enlarges the page twice and names what is cut or slides away", async () => {
    expect(await seen("/loupe", "clean", "visit_zoom")).toMatch(/^WARN .* cut in 1 places/);
    expect(await seen("/loupe-large", "clean", "visit_zoom")).toMatch(/^FAIL .*div#fixe/);
  }, 90_000);

  it("mirrors the page", async () => {
    expect(await seen("/rtl", "world", "visit_rtl")).toMatch(/^WARN right to left.*div#hors/);
  }, 60_000);

  it("lets the browser check a form, and never submits it", async () => {
    writes.length = 0;
    const of = (path: string) => seen(path, "flow", "visit_required");
    expect(await of("/formulaire")).toBe('PASS the browser stops at the empty field "Courriel"');
    expect(await of("/formulaire-muet")).toMatch(/^WARN the field "Nom" is marked mandatory/);
    expect(await of("/formulaire-bloque")).toMatch(/^FAIL .*"pays"/);
    expect(await of("/formulaire-script")).toMatch(/^SKIPPED .*own script/);
    expect(writes).toEqual([]);
  }, 120_000);

  it("notices a page that comes back empty", async () => {
    expect(await seen("/piege", "flow", "visit_back")).toMatch(/^FAIL .*without its content/);
  }, 60_000);

  it("accepts a download and a sign-in page, and asks no 'back' of a new tab", async () => {
    const { of } = await visit("/onglet", ["flow", "exit"]);
    expect(of("visit_journeys")).toMatch(/^PASS/);
    expect(of("visit_back")).toMatch(/^SKIPPED/);
    expect(of("visit_exit_path")).toMatch(/^PASS 1 journeys lead somewhere: "Télécharger"/);
  }, 60_000);

  it("names a missing file without its address, and ignores 'who am I' answered by 401", async () => {
    const verdict = await seen("/erreurs", "clean", "visit_errors");
    expect(verdict).toBe("WARN 2 of the page's own files do not load: manque.js");
  }, 60_000);

  it("sees a focus colour that arrives slowly", async () => {
    expect(await seen("/focus-lent", "clean", "visit_keyboard")).toMatch(/^PASS/);
  }, 60_000);

  it("recognises a menu made of buttons, and a checkbox as large as its label", async () => {
    expect(await seen("/menu-boutons", "flow", "visit_menu")).toBe(
      "PASS the menu opens and shows 2 more buttons"
    );
    expect(await seen("/cases", "clean", "visit_phone")).toMatch(/^PASS/);
  }, 90_000);

  it("keeps its time, and names each control it had no time for", async () => {
    const { result } = await visit("/bonne", undefined, { budgetMs: 1 });
    expect(result.visit?.reason).toBe("time budget reached");
    const late = result.findings.filter((item) => item.observed.startsWith("not done: the time"));
    expect(late.map((item) => item.id)).toEqual(
      expect.arrayContaining(["visit_back", "visit_menu", "visit_contrast", "visit_rtl"])
    );
    expect(late.every((item) => item.status === "SKIPPED")).toBe(true);
  }, 60_000);

  it("records how long the visit really took, not only the reading of the page", async () => {
    const { result } = await visit("/bonne", ["world"]);
    expect(result.totalDurationMs).toBeGreaterThanOrEqual(result.visit?.durationMs ?? 0);
    expect(result.totalDurationMs).toBeGreaterThan(result.durationMs);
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

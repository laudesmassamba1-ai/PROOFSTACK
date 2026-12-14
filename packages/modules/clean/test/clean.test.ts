import { describe, expect, it } from "vitest";
import { cleanFindings } from "../src/checks.js";

/**
 * CLEAN module tests.
 *
 * Two behaviours are load-bearing: a client-rendered shell must be *not measured*, and an
 * input with an id but no label must not count as labelled. Both used to be ways a page
 * could look clean without being usable.
 */

const PAGE = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Studio Kora — paiement</title>
  <meta name="description" content="Boutique de vêtements à Cotonou.">
</head>
<body>
  <header><nav>menu</nav></header>
  <main>
    <h1>Boubou</h1>
    <img src="/a.png" alt="Boubou brodé">
    <form><input type="tel" name="phone" aria-label="Téléphone"></form>
  </main>
  <footer>© Studio Kora</footer>
</body>
</html>`;

const run = (html: string, text = "Boubou", bytes = 4096) => cleanFindings({ html, text, bytes });
const statusOf = (findings: ReturnType<typeof run>, id: string) =>
  findings.find((item) => item.id === id)?.status;

describe("CLEAN", () => {
  it("recognises a well-formed page", () => {
    const findings = run(PAGE);
    for (const id of [
      "html_lang",
      "title",
      "meta_description",
      "viewport",
      "landmarks",
      "headings",
    ]) {
      expect(statusOf(findings, id), id).toBe("PASS");
    }
    expect(findings.find((item) => item.id === "title")?.observed).toBe("Studio Kora — paiement");
    expect(findings.find((item) => item.id === "meta_description")?.observed).toBe(
      "Boutique de vêtements à Cotonou."
    );
    expect(statusOf(findings, "image_alt")).toBe("PASS");
    expect(statusOf(findings, "field_labels")).toBe("PASS");
    expect(statusOf(findings, "rendered_dom")).toBe("PASS");
  });

  it("warns that the interface of a client-rendered shell was not measured", () => {
    const shell = `<html lang="en"><head><title>app</title>
      <meta name="viewport" content="width=device-width"><meta name="description" content="An app">
      </head><body><div id="root"></div><script src="/app.js"></script></body></html>`;
    const findings = run(shell, "app");
    for (const id of ["landmarks", "headings", "image_alt", "field_labels", "rendered_dom"]) {
      expect(statusOf(findings, id), id).toBe("WARN");
    }
    // The metadata is real and stays measured, even on a shell.
    expect(statusOf(findings, "html_lang")).toBe("PASS");
    expect(statusOf(findings, "viewport")).toBe("PASS");

    // A short login screen with a real form is content, not an empty shell.
    const login = run(
      `<html lang="en"><head><title>Sign in</title><script src="/app.js"></script></head><body><form><input type="email"><input type="password"><button>Sign in</button></form></body></html>`
    );
    expect(statusOf(login, "rendered_dom")).toBe("PASS");
    expect(login.find((item) => item.id === "field_labels")?.observed).toBe("2 of 2 unlabelled");
  });

  it("judges a short finished page that loads a script, instead of calling it a shell", () => {
    // The document example.com really serves: one paragraph, one script.
    const page = `<!doctype html><html lang=en><head><title>Example Domain</title></head><body>
      <p>This domain is for use in documentation examples without needing permission.</p>
      <script src=/s.js></script></body></html>`;
    const findings = run(page, "This domain is for use in documentation examples.");
    expect(findings.filter((item) => item.observed.includes("client-rendered shell"))).toEqual([]);
    expect(findings.find((item) => item.id === "headings")?.status).toBe("FAIL");
  });

  it("still calls a loading message a shell", () => {
    const page = `<html lang="en"><head><title>app</title></head><body><div id="root"><p>Loading…</p>
      </div><noscript><p>You need to enable JavaScript to run this application here.</p></noscript>
      <script src="/app.js"></script></body></html>`;
    const findings = run(page, "Loading…");
    expect(findings.find((item) => item.id === "rendered_dom")?.observed).toMatch(/shell/);
  });

  it("does not count a bare id as an accessible label", () => {
    const html = `<html lang="en"><head><title>Form</title></head><body><main><h1>Form</h1>
      <input id="email" name="email"><label for="phone">Phone</label><input id="phone" name="phone">
      </main></body></html>`;
    const labels = run(html).find((item) => item.id === "field_labels");
    expect(labels?.observed).toBe("1 of 2 unlabelled");
    expect(labels?.status).toBe("WARN");
  });

  it("fails a missing language and warns on a second h1", () => {
    const html = `<html><head><title>x</title></head><body><main><h1>one</h1><h1>two</h1></main></body></html>`;
    const findings = run(html);
    expect(statusOf(findings, "html_lang")).toBe("FAIL");
    expect(statusOf(findings, "headings")).toBe("WARN");
  });

  it("passes alt text when the page has no exposed images", () => {
    const findings = run(
      "<html lang='fr'><body><main><h1>x</h1><img src='/decorative.svg' hidden><img src='/private.svg' aria-hidden='true'></main></body></html>"
    );
    expect(statusOf(findings, "image_alt")).toBe("PASS");
    expect(findings.find((item) => item.id === "image_alt")?.observed).toBe("no images");
  });

  it("does not let hidden images inflate the missing-alt ratio", () => {
    const html = `${PAGE}<img src='/decorative.svg' hidden><img src='/content.svg'>`;
    const finding = run(html).find((item) => item.id === "image_alt");
    expect(finding?.status).toBe("FAIL");
    expect(finding?.observed).toBe("1 of 2 without alt");
  });

  it("flags an oversized HTML document", () => {
    const findings = run(PAGE, "Boubou", 700_000);
    expect(statusOf(findings, "html_weight")).toBe("FAIL");
  });

  it("fails a document with no doctype and warns on a heading gap", () => {
    const html = `<html lang="fr"><head><title>Boutique en ligne</title></head><body><main><h1>one</h1><h4>deep</h4></main></body></html>`;
    const findings = run(html);
    expect(statusOf(findings, "doctype")).toBe("FAIL");
    expect(statusOf(findings, "heading_order")).toBe("WARN");
  });

  it("warns on a duplicated id and on a generic link name", () => {
    const html = `${PAGE}<a href="/a" id="x">Produit</a><a href="/b" id="x">Cliquez ici</a>`;
    const findings = run(html);
    expect(statusOf(findings, "duplicate_ids")).toBe("WARN");
    expect(statusOf(findings, "link_text")).toBe("WARN");
  });

  it("fails a link with no accessible name", () => {
    const html = `${PAGE}<a href="/a"><span></span></a>`;
    const finding = run(html).find((item) => item.id === "link_text");
    expect(finding?.status).toBe("FAIL");
    expect(finding?.observed).toContain("no accessible name");
  });

  it("honours an aria-labelledby name and ignores hidden links", () => {
    expect(statusOf(run(`${PAGE}<a href="/a" aria-labelledby="nav-a">→</a>`), "link_text")).toBe(
      "PASS"
    );
    expect(statusOf(run(`${PAGE}<a href="/a" hidden>→</a>`), "link_text")).toBe("PASS");
  });

  it("does not demand a title on a hidden iframe", () => {
    const hidden = `${PAGE}<iframe hidden src="https://video.example/embed"></iframe>`;
    expect(statusOf(run(hidden), "iframe_title")).toBe("PASS");
    const announced = `${PAGE}<iframe aria-hidden="true" src="https://video.example/embed"></iframe>`;
    expect(statusOf(run(announced), "iframe_title")).toBe("PASS");
  });

  it("judges the title of an iframe, and passes when there is none", () => {
    expect(statusOf(run(PAGE), "iframe_title")).toBe("PASS");
    const untitled = run(`${PAGE}<iframe src="https://video.example/embed"></iframe>`);
    expect(statusOf(untitled, "iframe_title")).toBe("FAIL");
    const titled = run(
      `${PAGE}<iframe title="Vidéo de démonstration" src="https://video.example/embed"></iframe>`
    );
    expect(statusOf(titled, "iframe_title")).toBe("PASS");
  });

  it("warns on a non-BCP-47 language and on blocked zoom", () => {
    const html = `<html lang="english"><head><title>Boutique en ligne</title><meta name="viewport" content="width=device-width, maximum-scale=1"></head><body><main><h1>x</h1></main></body></html>`;
    const findings = run(html);
    expect(statusOf(findings, "html_lang")).toBe("WARN");
    expect(statusOf(findings, "viewport")).toBe("WARN");
  });

  it("only ever emits findings attributed to clean", () => {
    expect(new Set(run(PAGE).map((item) => item.module))).toEqual(new Set(["clean"]));
  });
});

describe("CLEAN — rendered page", () => {
  it("says the checks ran on the JavaScript-rendered document, not the shell", () => {
    const html = `<!doctype html><html lang="fr"><head><title>Une page rendue par le navigateur</title>
      <meta name="viewport" content="width=device-width, initial-scale=1"></head>
      <body><main><h1>Titre</h1><p>${"Un paragraphe réel. ".repeat(30)}</p></main></body></html>`;
    const rendered = cleanFindings({ html, text: "contenu", bytes: 4096, rendered: true });
    const served = cleanFindings({ html, text: "contenu", bytes: 4096 });
    expect(rendered.find((item) => item.id === "rendered_dom")).toMatchObject({
      status: "PASS",
      observed: "measured from the JavaScript-rendered document",
    });
    expect(served.find((item) => item.id === "rendered_dom")?.observed).toBe(
      "content present in the HTML"
    );
  });
});

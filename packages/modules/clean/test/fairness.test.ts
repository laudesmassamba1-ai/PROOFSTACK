import { describe, expect, it } from "vitest";
import { cleanFindings, imageFindings, pageStructure } from "../src/index.js";

/** Verdicts a correct page used to receive, and one defect that used to pass. */
const page = (body: string, head = "") =>
  `<!doctype html><html lang="fr"><head><title>Boutique en ligne</title>${head}</head><body><h1>Boutique</h1>${body}</body></html>`;
const run = (html: string, extra: Partial<Parameters<typeof cleanFindings>[0]> = {}) => {
  const findings = [
    ...cleanFindings({ html, text: "Boutique ".repeat(50), bytes: 4096, ...extra }),
    ...imageFindings({ html }),
  ];
  return (id: string) => {
    const found = findings.find((item) => item.id === id);
    return `${found?.status} ${found?.observed}`;
  };
};

describe("CLEAN — a correct page is not accused", () => {
  it("reads a tag whose class contains '>', as Tailwind writes them", () => {
    const of = run(
      page(
        `<img class="[&>svg]:size-4" alt="Facture" width="4" height="4" src="/a.png">
         <input class="[&>svg]:p-1" aria-label="Nom">
         <a class="[&>svg]:size-4" href="/x">Tarifs</a>`
      )
    );
    expect(of("image_alt")).toMatch(/^PASS/);
    expect(of("image_alt_present")).toMatch(/^PASS/);
    expect(of("field_labels")).toMatch(/^PASS/);
    expect(of("link_text")).toBe("PASS 1 named link(s)");
  });

  it("does not count what is in a comment, a script or a noscript as part of the page", () => {
    const of = run(
      page(`<!-- <img src="/old.png"><a href="/x"></a> -->
        <script>const t = '<img src="/t.png"><h1>x</h1><a href="/y"></a>';</script>
        <noscript><img height="1" width="1" src="https://pixel.example/tr"></noscript>`)
    );
    expect(of("image_alt")).toBe("PASS no images");
    expect(of("image_alt_present")).toMatch(/^PASS 0 of 0/);
    expect(of("headings")).toMatch(/^PASS 1 h1/);
    expect(of("link_text")).toBe("PASS no links");
  });

  it("accepts an empty alt written without a value, and refuses data-alt", () => {
    expect(run(page('<img alt src="/deco.png">'))("image_alt")).toMatch(/^PASS/);
    expect(run(page('<img data-alt="Facture" src="/a.png">'))("image_alt")).toMatch(/^FAIL/);
  });

  it("counts a landmark declared with a role", () => {
    const roles = `<div role="banner"></div><div role="navigation"></div><div role="main"></div>`;
    expect(run(page(roles))("landmarks")).toMatch(/^PASS/);
  });

  it("reads the zoom limit as a number", () => {
    const zoom = (content: string) =>
      run(page("", `<meta name="viewport" content="width=device-width, ${content}">`))("viewport");
    expect(zoom("maximum-scale=5")).toMatch(/^PASS/);
    expect(zoom("user-scalable=yes")).toMatch(/^PASS/);
    expect(zoom("user-scalable=0")).toBe("WARN zoom disabled");
    expect(zoom("maximum-scale=1.0")).toBe("WARN zoom disabled");
    const structure = pageStructure(
      page("", '<meta name="viewport" content="user-scalable=0">'),
      ""
    );
    expect(structure.viewport.zoomAllowed).toBe(false);
  });

  it("lets the first images load at once: they are the ones on screen", () => {
    const image = (n: number, lazy: boolean) =>
      `<img src="/${n}.png" alt="Article ${n}" width="4" height="4"${lazy ? ' loading="lazy"' : ""}>`;
    const hero = [1, 2, 3, 4, 5].map((n) => image(n, n > 1)).join("");
    expect(run(page(hero))("image_loading")).toMatch(/^PASS/);
    const eager = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => image(n, false)).join("");
    expect(run(page(eager))("image_loading")).toMatch(/^FAIL/);
  });

  it("does not blame the author for the styles a script wrote while animating", () => {
    const animated = page('<div style="opacity:1"></div>'.repeat(60));
    const of = run(animated, { rendered: true, served: page("<div></div>") });
    expect(of("inline_styles")).toMatch(/^PASS 0 /);
    expect(run(animated)("inline_styles")).toMatch(/^FAIL 60 /);
  });
});

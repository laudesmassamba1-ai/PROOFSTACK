import { describe, expect, it } from "vitest";
import { scanPage } from "../src/page-scan.js";

/** Verdicts a correct page used to receive from the page scan. */
async function scan(
  body: string,
  options: {
    head?: string;
    lang?: string;
    answer?: (path: string) => Response | null;
    extra?: Parameters<typeof scanPage>[1];
  } = {}
) {
  const html = `<!doctype html><html lang="${options.lang ?? "fr"}"><head><title>Boutique</title>${options.head ?? ""}</head><body>${body}</body></html>`;
  const result = await scanPage("https://shop.example/", {
    ownershipHint: "local",
    fetchImpl: (async (input: string | URL | Request) =>
      options.answer?.(new URL(String(input)).pathname) ??
      new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } })) as never,
    ...options.extra,
  });
  const of = (id: string) => {
    const found = result.findings.find((item) => item.id === id);
    return found ? `${found.status} ${found.observed}` : "absent";
  };
  return { result, of };
}

describe("page scan — a correct page is not accused", () => {
  it("judges nothing of a page it has not seen: an unrendered shell is skipped", async () => {
    const { result, of } = await scan('<div id="root"></div><script src="/app.js"></script>');
    for (const id of [
      "input_hints",
      "price_format",
      "ambiguous_dates",
      "translation_targets",
      "export_affordances",
      "refund_path",
      "journey_entry",
      "payment_methods",
    ]) {
      expect(of(id), id).toMatch(/^SKIPPED .*shell/);
    }
    // The words the caller reads stay true: no module passes on an empty page.
    for (const module of ["flow", "world", "exit"]) {
      expect(result.modules.find((item) => item.module === module)?.verdict, module).not.toBe(
        "pass"
      );
    }
  });

  it("does not fail a cart that asks the visitor to sign in", async () => {
    const answer = (status: number) => (path: string) =>
      path === "/panier" ? new Response("", { status }) : null;
    const cart = '<main><h1>B</h1><a href="/panier">Panier</a></main>';
    expect((await scan(cart, { answer: answer(401) })).of("journey_reachable")).toMatch(/^SKIPPED/);
    expect((await scan(cart, { answer: answer(429) })).of("journey_reachable")).toMatch(/^SKIPPED/);
    expect((await scan(cart, { answer: answer(404) })).of("journey_reachable")).toMatch(/^FAIL/);
  });

  it("does not take an article about payments for a checkout", async () => {
    const { of } = await scan('<main><a href="/blog/payment-tips">Conseils</a></main>');
    expect(of("journey_entry")).toContain("no checkout");
  });

  it("does not read a version or an IP address as a date", async () => {
    const { of } = await scan("<main><p>Version 2.10.15, serveur 10.12.34.56, 24/7</p></main>");
    expect(of("ambiguous_dates")).toMatch(/^PASS/);
    const real = await scan("<main><p>Livraison le 03/04/2026</p></main>");
    expect(real.of("ambiguous_dates")).toBe("WARN 03/04/2026");
  });

  it("sees a price in euros, and one convention repeated is one convention", async () => {
    const { of } = await scan(
      "<main><p>Abonnement 25 € par mois, puis 30 € ou 40,50 €.</p></main>"
    );
    expect(of("price_format")).toBe("PASS symbol after the amount (fr/de convention)");
    const mixed = await scan("<main><p>25 € ou $30.00</p></main>");
    expect(mixed.of("price_format")).toMatch(/^WARN/);
  });

  it("asks a refund policy of a shop, not of an article", async () => {
    const article = await scan("<main><h1>Histoire</h1><p>Retour sur une époque.</p></main>");
    expect(article.of("refund_path")).toMatch(/^SKIPPED/);
    const shop = await scan('<main><a href="/panier">Panier</a><p>Chemise 25 €</p></main>');
    expect(shop.of("refund_path")).toMatch(/^WARN/);
  });

  it("does not want a keyboard hint on a search box or a checkbox", async () => {
    const { of } = await scan(
      '<main><input type="search" name="q"><input type="checkbox" name="ok"></main>'
    );
    expect(of("input_hints")).toMatch(/^PASS/);
    const form = await scan('<main><input name="telephone"></main>');
    expect(form.of("input_hints")).toMatch(/^WARN/);
  });

  it("does not claim print rules are missing when the stylesheet was not read", async () => {
    const external = await scan("<main>x</main>", {
      head: '<link rel="stylesheet" href="/a.css">',
    });
    expect(external.of("print_styles")).toMatch(/^SKIPPED/);
    const declared = await scan("<main>x</main>", {
      head: '<link rel="stylesheet" media="print" href="/p.css">',
    });
    expect(declared.of("print_styles")).toMatch(/^PASS/);
    expect((await scan("<main>x</main>")).of("print_styles")).toMatch(/^WARN/);
  });

  it("does not call any page with the word wave a Mobile Money shop", async () => {
    const { of } = await scan("<main><p>A new wave of design</p></main>");
    expect(of("payment_methods")).not.toContain("Mobile Money");
  });

  it("does not judge the page on a summary of it that has no language, title level or viewport", async () => {
    const { of, result } = await scan('<div id="root"></div><script src="/app.js"></script>', {
      extra: {
        renderer: {
          render: async () => ({
            html: `<!doctype html><html><head><title></title></head><body><main><h2>Titre</h2><p>${"texte ".repeat(200)}</p></main></body></html>`,
            finalUrl: "https://shop.example/",
            status: 200,
            basis: "rendered_dom" as const,
            partial: true,
          }),
        },
      },
    });
    expect(of("html_lang")).toBe("PASS fr");
    expect(of("headings")).toMatch(/shell/);
    expect(result.renderedInBrowser).toBe(false);
  });

  it("weighs the HTML the server sent, not the one scripts built from it", async () => {
    const { of } = await scan('<div id="root"></div><script src="/app.js"></script>', {
      extra: {
        renderer: {
          render: async () => ({
            html: `<!doctype html><html lang="fr"><head><title>App</title></head><body><main>${"<p>texte</p>".repeat(60_000)}</main></body></html>`,
            finalUrl: "https://shop.example/",
            status: 200,
            basis: "rendered_dom" as const,
          }),
        },
      },
    });
    expect(of("html_weight")).toMatch(/^PASS/);
  });
});

describe("page scan — what is said to someone who has not proven the site is theirs", () => {
  it("does not announce a journey that was not found", async () => {
    const { of } = await scan("<main><h1>Histoire</h1></main>", {
      extra: { ownershipHint: "remote" },
    });
    expect(of("journey_entry")).toBe("PASS no entry point to the journey was found on this page");
  });

  it("does not call a whole page right-to-left for one Arabic link", async () => {
    const { of } = await scan('<main><h1>Langues</h1><a lang="ar" dir="rtl">العربية</a></main>');
    expect(of("rtl_support")).toBe("PASS no direction declared: browser default LTR");
  });

  it("does not turn 'no entry point' into 'it does not answer' when it withholds locations", async () => {
    const remote = { ownershipHint: "remote" as const };
    const bare = await scan("<main><h1>Article</h1></main>", { extra: remote });
    expect(bare.of("journey_reachable")).toBe(
      "SKIPPED no checkout entry point was found on this page"
    );
    const closed = await scan('<main><a href="/checkout">Commander</a></main>', {
      answer: (path) => (path === "/checkout" ? new Response("", { status: 401 }) : null),
      extra: remote,
    });
    expect(closed.of("journey_reachable")).toBe(
      "SKIPPED the entry point refuses an anonymous visitor (status withheld)"
    );
  });
});

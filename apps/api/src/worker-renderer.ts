/**
 * A browser renderer for the deployed Worker.
 *
 * The Worker has Cloudflare's `browser` binding (declared in wrangler.toml). This adapter
 * turns the existing `browsePage` reader into the `PageRenderer` the scanner consumes, so
 * a single-page application is rendered and crawled on Cloudflare exactly as it is on the
 * local Node server. No new infrastructure, no new secret: the binding is the same one the
 * interactive browser and the assistant already use.
 *
 * `browsePage` returns visible text, links and form fields, not the full DOM, so the
 * scanner's markup checks still read the server HTML. The renderer's job here is to supply
 * the links the crawl needs and the forms the login detection needs; the report says what
 * was actually measured.
 */
import { type PageRenderer, runVisit } from "@proofcore/core";
import { browsePage, signInWithBinding } from "./browser-render.js";
import { type PuppeteerPage, puppeteerVisitPage } from "./worker-visit.js";

export function workerRenderer(
  binding: unknown,
  env: Record<string, string | undefined>
): PageRenderer {
  return {
    // Only expose the browser sign-in when a browser binding exists. Without one the
    // engine's HTTP ladder still runs; an exposed method that always fails would take
    // its place and silently turn a real login opportunity into a refusal.
    ...(binding === undefined
      ? {}
      : {
          async signIn(input) {
            return signInWithBinding(binding, input);
          },
          // One browser per visit: nothing a customer's page stored outlives the visit.
          async visit(input) {
            const puppeteer = await import("@cloudflare/puppeteer");
            const browser = await puppeteer.default.launch(binding as never);
            try {
              const page = (await browser.newPage()) as unknown as PuppeteerPage;
              return await runVisit(await puppeteerVisitPage(page), input);
            } finally {
              await browser.close().catch(() => undefined);
            }
          },
        }),
    async render(input) {
      const page = await browsePage({
        url: new URL(input.url),
        env,
        ...(binding === undefined ? {} : { browserBinding: binding }),
      });
      if (page.basis !== "rendered_dom") return null;
      // Rebuild a minimal DOM from what the browser actually observed. The scanner reads
      // links, forms and text from it; nothing here is invented beyond the observed facts.
      const links = (page.links ?? [])
        .map((link) => `<a href="${escapeAttribute(link.href)}">${escapeText(link.text)}</a>`)
        .join("\n");
      const headings = (page.headings ?? [])
        .map((heading) => `<h2>${escapeText(heading)}</h2>`)
        .join("\n");
      const forms = (page.forms ?? [])
        .map((form) => {
          const attributes = [
            form.action === null ? "" : `action="${escapeAttribute(form.action)}"`,
            `method="${form.method === "post" ? "post" : "get"}"`,
          ]
            .filter(Boolean)
            .join(" ");
          const fields = form.fields
            .map(
              (field) =>
                `<input type="${escapeAttribute(field.type)}" name="${escapeAttribute(field.name)}">`
            )
            .join("");
          return `<form ${attributes}>${fields}</form>`;
        })
        .join("\n");
      const html = `<!doctype html><html><head><title>${escapeText(page.title ?? "")}</title></head><body><main>${headings}${links}${forms}<p>${escapeText(page.text)}</p></main></body></html>`;
      return {
        html,
        finalUrl: page.finalUrl,
        status: page.status ?? 200,
        basis: "rendered_dom",
      };
    },
  };
}

function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttribute(value: string): string {
  return escapeText(value).replace(/"/g, "&quot;");
}

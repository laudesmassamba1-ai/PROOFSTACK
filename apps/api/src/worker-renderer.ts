/**
 * A browser renderer for the deployed Worker.
 *
 * The Worker has Cloudflare's `browser` binding (declared in wrangler.toml). This adapter
 * turns the existing `browsePage` reader into the `PageRenderer` the scanner consumes, so
 * a single-page application is rendered and crawled on Cloudflare exactly as it is on the
 * local Node server. No new infrastructure, no new secret: the binding is the same one the
 * interactive browser and the assistant already use.
 *
 * With the binding, the scanner gets the document the browser drew. Without it, the REST
 * endpoint answers through `browsePage`, which returns visible text, links and form fields,
 * not the DOM: that summary supplies the links the crawl needs and the forms the login
 * detection needs, and is marked `partial` so the markup checks keep reading the server HTML.
 */
import { type PageRenderer, runVisit } from "@proofcore/core";
import { browsePage, signInWithBinding } from "./browser-render.js";
import { RENDERED_DOM_SCRIPT } from "./rendered-dom.js";
import { type PuppeteerPage, puppeteerVisitPage } from "./worker-visit.js";

/** Open one address in a tab and return the document the browser made of it. */
export async function renderInTab(page: PuppeteerPage, url: string, allowPrivate = false) {
  const tab = await puppeteerVisitPage(page, allowPrivate);
  const { status } = await tab.goto(url, 20_000);
  const raw = (await tab.evaluate(RENDERED_DOM_SCRIPT)) as { html?: string; url?: string };
  if (!raw.html) return null;
  return {
    html: raw.html,
    finalUrl: raw.url || url,
    status: status ?? 200,
    basis: "rendered_dom" as const,
  };
}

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
      if (binding !== undefined) {
        const puppeteer = await import("@cloudflare/puppeteer");
        const browser = await puppeteer.default.launch(binding as never);
        try {
          return await renderInTab(
            (await browser.newPage()) as unknown as PuppeteerPage,
            input.url
          );
        } finally {
          await browser.close().catch(() => undefined);
        }
      }
      const page = await browsePage({
        url: new URL(input.url),
        env,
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
        partial: true,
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

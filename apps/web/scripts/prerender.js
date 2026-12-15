/**
 * Pre-renders one static HTML file per page, so a crawler that does not run JavaScript
 * still reads that page's own title, description and structured data.
 *
 * Why this exists: the app is a single document. Every route answered the same HTML —
 * the shell's title and canonical — and the real metadata was applied by React after
 * the bundle loaded. Google renders JavaScript, so it eventually saw the right page,
 * but link-preview crawlers, RSS readers, and every engine that does not execute a
 * bundle only ever saw the home page. That is the definition of duplicate content: a
 * bingbot that skips JS would have indexed seventeen copies of `/`.
 *
 * The output is not a second source of truth. It is generated from the same modules the
 * browser uses (`PAGES`, `INDEXABLE`, `structuredData`, the dictionaries), so a page
 * cannot exist in one and not the other: `pages.prerender.test.ts` pins that the
 * emitted files match the catalogue. The React app still applies the same metadata at
 * runtime — it overwrites the identical values, it never contradicts them.
 *
 * Usage: `node --import tsx scripts/prerender.js` after `vite build` (see package.json
 * `build`). tsx is needed because the sources it imports are TypeScript — the point is
 * to read them, not to restate them. The callback keeps `.js` specifiers working.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { en } from "../src/i18n/dictionaries.js";
import { BRAND, SITE, shareImage, structuredData } from "../src/lib/page-meta.js";
import { INDEXABLE, PAGES } from "../src/lib/pages.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
/** The navigation labels, read from the same dictionary the interface uses. */
const NAV = {
  "nav.home": { to: "/", label: en["nav.home"] },
  "nav.product": { to: "/product", label: en["nav.product"] },
  "nav.world": { to: "/world", label: en["nav.world"] },
  "nav.flow": { to: "/flow", label: en["nav.flow"] },
  "nav.exit": { to: "/exit", label: en["nav.exit"] },
  "nav.fail": { to: "/fail", label: en["nav.fail"] },
  "nav.clean": { to: "/clean", label: en["nav.clean"] },
  "nav.offense": { to: "/offense", label: en["nav.offense"] },
  "nav.pricing": { to: "/pricing", label: en["nav.pricing"] },
  "nav.docs": { to: "/docs", label: en["nav.docs"] },
  "nav.download": { to: "/download", label: en["nav.download"] },
  "nav.changelog": { to: "/changelog", label: en["nav.changelog"] },
  "nav.security": { to: "/security", label: en["nav.security"] },
  "nav.support": { to: "/support", label: en["nav.support"] },
  "nav.terms": { to: "/legal/terms", label: en["nav.terms"] },
  "nav.notice": { to: "/legal/notice", label: en["nav.notice"] },
  "nav.sales": { to: "/legal/sales", label: en["nav.sales"] },
  "nav.privacy": { to: "/legal/privacy", label: en["nav.privacy"] },
  "nav.cookies": { to: "/legal/cookies", label: en["nav.cookies"] },
};

/** Renders a value as HTML text: the titles and descriptions contain `&`, `—` and quotes. */
const escapeHtml = (value) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Replaces (or inserts) one tag in the document head, keeping the template's order. */
function setTag(html, pattern, tag) {
  return pattern.test(html)
    ? html.replace(pattern, tag)
    : html.replace("</head>", `    ${tag}\n  </head>`);
}

/**
 * The visible fallback: what a reader without JavaScript sees, and what the crawler that
 * does not execute the bundle reads as body text.
 *
 * It is the page's own title, description and search terms — the same words the app
 * renders. It is not a copy of the interface, and it never claims the app's statuses:
 * a static "everything passed" would be a lie about a site nobody checked. The title is
 * deliberately not an `<h1>`: the real heading is rendered by the app, and two of them
 * would be a heading structure no reader should meet. The app clears this block on mount.
 */
function fallback(meta, copy) {
  const topics = copy.keywords.filter((word) => !/^PROOFCORE|^ProofCore$/i.test(word));
  return `    <div id="root">
      <main>
        <p>${escapeHtml(copy.title)}</p>
        <p>${escapeHtml(copy.description)}</p>
        <h2>${escapeHtml(meta.path === "/" ? "Sections" : "PROOFCORE")}</h2>
        <ul>
${Object.values(NAV)
  .map((entry) => `          <li><a href="${entry.to}">${escapeHtml(entry.label)}</a></li>`)
  .join("\n")}
        </ul>
        <h2>${escapeHtml("Topics")}</h2>
        <p>${topics.map(escapeHtml).join(" · ")}</p>
        <p><a href="${SITE}${meta.path}">${escapeHtml(BRAND)}</a></p>
      </main>
    </div>`;
}

function render(template, meta) {
  const resolved = {
    title: meta.en.title,
    description: meta.en.description,
    keywords: meta.en.keywords,
    url: meta.path === "/" ? `${SITE}/` : `${SITE}${meta.path}`,
    noindex: meta.noindex === true,
  };
  const nav = [...new Set(INDEXABLE.map((page) => page.navKey).filter(Boolean))].map(
    (key) => NAV[key] ?? { to: "/", label: BRAND }
  );
  const jsonLd = JSON.stringify(structuredData(resolved, "en", nav));
  const robots = resolved.noindex
    ? "noindex, nofollow"
    : "index, follow, max-image-preview:large, max-snippet:-1";

  let html = template;
  html = setTag(html, /<title>[^<]*<\/title>/, `<title>${escapeHtml(resolved.title)}</title>`);
  html = setTag(
    html,
    /<meta\s+name="description"[\s\S]*?\/>/,
    `<meta name="description" content="${escapeHtml(resolved.description)}" />`
  );
  html = setTag(
    html,
    /<link rel="canonical"[^>]*>/,
    `<link rel="canonical" href="${resolved.url}" />`
  );
  html = setTag(html, /<meta name="robots"[^>]*>/, `<meta name="robots" content="${robots}" />`);
  html = setTag(
    html,
    /<meta property="og:title"[^>]*>/,
    `<meta property="og:title" content="${escapeHtml(resolved.title)}" />`
  );
  html = setTag(
    html,
    /<meta property="og:description"[^>]*>/,
    `<meta property="og:description" content="${escapeHtml(resolved.description)}" />`
  );
  html = setTag(
    html,
    /<meta property="og:url"[^>]*>/,
    `<meta property="og:url" content="${resolved.url}" />`
  );
  html = setTag(
    html,
    /<meta name="twitter:title"[^>]*>/,
    `<meta name="twitter:title" content="${escapeHtml(resolved.title)}" />`
  );
  html = setTag(
    html,
    /<meta name="twitter:description"[^>]*>/,
    `<meta name="twitter:description" content="${escapeHtml(resolved.description)}" />`
  );
  const image = shareImage(resolved.url, "en");
  html = setTag(
    html,
    /<meta property="og:image"[^>]*>/,
    `<meta property="og:image" content="${image.url}" />`
  );
  html = setTag(
    html,
    /<meta property="og:image:alt"[^>]*>/,
    `<meta property="og:image:alt" content="${escapeHtml(image.alt)}" />`
  );
  html = setTag(
    html,
    /<meta name="twitter:image"[^>]*>/,
    `<meta name="twitter:image" content="${image.url}" />`
  );
  // A previous run (or a template that already carries a page graph) must not leave two
  // blocks behind: the first one would describe another route on this page.
  html = html.replace(/\s*<script type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/g, "");
  html = html.replace(
    "</head>",
    `    <script type="application/ld+json" data-purpose="page">${jsonLd}</script>\n  </head>`
  );
  html = html.replace(/<div id="root"><\/div>/, () => fallback(meta, meta.en));
  return html;
}

function targetOf(path, dist) {
  return path === "/"
    ? join(dist, "index.html")
    : join(dist, `${path.replace(/^\//, "")}/index.html`);
}

export function prerender({ dist = DIST } = {}) {
  const template = readFileSync(join(dist, "index.html"), "utf8");
  const written = [];
  for (const meta of Object.values(PAGES)) {
    const target = targetOf(meta.path, dist);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, render(template, meta));
    written.push(target);
  }
  return written;
}

/**
 * `--verify` turns the build into a check instead of a hope: every page of the
 * catalogue has its file, and every file it should own carries its own title. A
 * prerender that silently skipped a page would ship exactly the duplicate content it
 * was written to remove.
 */
export function verify({ dist = DIST } = {}) {
  const problems = [];
  for (const meta of Object.values(PAGES)) {
    let html;
    try {
      html = readFileSync(targetOf(meta.path, dist), "utf8");
    } catch {
      problems.push(`${meta.path}: no prerendered file`);
      continue;
    }
    const title = (html.match(/<title>([^<]*)<\/title>/) ?? [])[1] ?? "";
    if (title !== escapeHtml(meta.en.title).replace(/&quot;/g, '"'))
      problems.push(`${meta.path}: title is « ${title} », expected the page's own`);
    if (!html.includes('type="application/ld+json"'))
      problems.push(`${meta.path}: no structured data`);
    if (meta.path !== "/" && !html.includes(`href="${SITE}${meta.path}"`))
      problems.push(`${meta.path}: no canonical pointing at itself`);
  }
  const stray = readdirSync(dist, { recursive: true })
    .map(String)
    .filter((path) => path.endsWith("index.html") && path !== "index.html");
  const known = new Set(Object.values(PAGES).map((meta) => targetOf(meta.path, dist)));
  for (const path of stray) {
    if (!known.has(join(dist, path)))
      problems.push(`${path}: prerendered but not in the catalogue`);
  }
  return problems;
}

if (!process.env.PRERENDER_LIBRARY) {
  const files = prerender({ dist: process.env.PRERENDER_DIST ?? DIST });
  process.stdout.write(`prerender: ${files.length} pages\n`);
  const problems = verify({ dist: process.env.PRERENDER_DIST ?? DIST });
  if (problems.length > 0) {
    process.stderr.write(`prerender: ${problems.length} problem(s)\n${problems.join("\n")}\n`);
    process.exit(1);
  }
}

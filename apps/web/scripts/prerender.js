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
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { en, fr } from "../src/i18n/dictionaries.js";
import {
  alternatesOf,
  BRAND,
  resolveMeta,
  shareImage,
  structuredData,
} from "../src/lib/page-meta.js";
import { INDEXABLE, PAGES } from "../src/lib/pages.js";
import { localizedPath } from "../src/lib/site-locale.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
/** Where `vite build --ssr` puts the renderer, next to the bare shell and the manifest. */
const RENDERER = join(ROOT, "node_modules/.prerender");
const LABELS = { en, fr };

/** The source of each public page, to link the stylesheets its own chunk would bring late. */
const SOURCES = {
  "/": "Home",
  "/product": "Product",
  "/world": "ModulePage",
  "/flow": "ModulePage",
  "/exit": "ModulePage",
  "/fail": "ModulePage",
  "/clean": "ModulePage",
  "/offense": "ModulePage",
  "/pricing": "Pricing",
  "/download": "Download",
  "/docs": "Docs",
  "/changelog": "Changelog",
  "/security": "Security",
  "/support": "Account",
  "/legal/terms": "Legal",
  "/legal/notice": "Legal",
  "/legal/sales": "Legal",
  "/legal/privacy": "Legal",
  "/legal/cookies": "Legal",
  "/404": "NotFound",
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

/** Stylesheets and scripts of one page's chunk that the shell does not already load. */
function headLinks(path, manifest, template) {
  const styles = new Set();
  const scripts = new Set();
  const visit = (key) => {
    const chunk = manifest[key];
    if (!chunk || scripts.has(chunk.file)) return;
    scripts.add(chunk.file);
    for (const file of chunk.css ?? []) styles.add(file);
    for (const child of chunk.imports ?? []) visit(child);
  };
  visit(`src/pages/${SOURCES[path]}.tsx`);
  if (scripts.size === 0) throw new Error(`${path}: no built chunk for ${SOURCES[path]}`);
  const missing = (file) => !template.includes(`/${file}"`);
  return [
    ...[...styles].filter(missing).map((file) => `<link rel="stylesheet" href="/${file}">`),
    ...[...scripts].filter(missing).map((file) => `<link rel="modulepreload" href="/${file}">`),
  ].join("\n    ");
}

/** `body`: the page as the app draws it, or nothing for a screen that needs a session. */
function render(template, meta, locale, body, links = "") {
  const resolved = resolveMeta(meta, locale);
  const nav = INDEXABLE.map((page) => ({ to: page.path, label: LABELS[locale][page.navKey] }));
  const jsonLd = JSON.stringify(structuredData(resolved, locale, nav)).replace(/</g, "\\u003c");
  const robots = resolved.noindex
    ? "noindex, nofollow"
    : "index, follow, max-image-preview:large, max-snippet:-1";

  let html = template.replace(/<html lang="[^"]*"/, `<html lang="${locale}"`);
  html = html.replace(/\s*<link rel="alternate" hreflang[^>]*>/g, "");
  const alternates = alternatesOf(meta).map(
    ({ hreflang, url }) => `<link rel="alternate" hreflang="${hreflang}" href="${url}" />`
  );
  html = html.replace("</head>", `    ${[...alternates, links].join("\n    ")}\n  </head>`);
  const [here, other] = locale === "fr" ? ["fr_FR", "en_US"] : ["en_US", "fr_FR"];
  html = setTag(
    html,
    /<meta property="og:locale"[^>]*>/,
    `<meta property="og:locale" content="${here}" />`
  );
  html = setTag(
    html,
    /<meta property="og:locale:alternate"[^>]*>/,
    `<meta property="og:locale:alternate" content="${other}" />`
  );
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
  const image = shareImage(resolved.url, locale);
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
  html = html.replace(/<div id="root"><\/div>/, () => `<div id="root">${body}</div>`);
  return html;
}

function targetOf(path, dist) {
  return path === "/"
    ? join(dist, "index.html")
    : join(dist, `${path.replace(/^\//, "")}/index.html`);
}

/** Every file to write: a public page once per language, a session screen once. */
function outputs() {
  return Object.values(PAGES).flatMap((meta) =>
    meta.noindex === true && meta !== PAGES.notFound
      ? [{ meta, locale: "en", path: meta.path, drawn: false }]
      : ["en", "fr"].map((locale) => ({
          meta,
          locale,
          path: localizedPath(meta.path, locale),
          drawn: true,
        }))
  );
}

export async function prerender({ dist = DIST, renderer = RENDERER } = {}) {
  const built = join(dist, ".vite/manifest.json");
  if (existsSync(built)) {
    // Fresh from `vite build`: keep the bare shell and the manifest out of what is published.
    writeFileSync(join(renderer, "manifest.json"), readFileSync(built));
    writeFileSync(join(renderer, "shell.html"), readFileSync(join(dist, "index.html")));
    rmSync(join(dist, ".vite"), { recursive: true });
  }
  const template = readFileSync(join(renderer, "shell.html"), "utf8");
  const manifest = JSON.parse(readFileSync(join(renderer, "manifest.json"), "utf8"));
  // Vite writes modules, and a folder under node_modules is read as CommonJS by default.
  writeFileSync(join(renderer, "package.json"), '{"type":"module"}\n');
  const { renderPage } = await import(pathToFileURL(join(renderer, "entry-prerender.js")).href);

  const written = [];
  const write = (target, html) => {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, html);
    written.push(target);
  };
  for (const { meta, locale, path, drawn } of outputs()) {
    const body = drawn ? await renderPage(meta.path, locale) : "";
    const links = drawn ? headLinks(meta.path, manifest, template) : "";
    write(targetOf(path, dist), render(template, meta, locale, body, links));
  }
  // What an authenticated address answers. The home page used to stand in for it, and would
  // now flash before the workspace.
  const app = { ...PAGES.signin, path: "/app", en: { ...PAGES.signin.en, title: BRAND } };
  write(join(dist, "shell.html"), render(template, app, "en", ""));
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
  const expected = outputs();
  const bodies = new Map();
  for (const { meta, locale, path, drawn } of expected) {
    let html;
    try {
      html = readFileSync(targetOf(path, dist), "utf8");
    } catch {
      problems.push(`${path}: no prerendered file`);
      continue;
    }
    const resolved = resolveMeta(meta, locale);
    const title = (html.match(/<title>([^<]*)<\/title>/) ?? [])[1] ?? "";
    if (title !== escapeHtml(resolved.title))
      problems.push(`${path}: title is « ${title} », expected the page's own`);
    if (!html.includes('type="application/ld+json"')) problems.push(`${path}: no structured data`);
    if (!html.includes(`<link rel="canonical" href="${resolved.url}"`))
      problems.push(`${path}: no canonical pointing at itself`);
    if (!html.includes(`<html lang="${locale}"`)) problems.push(`${path}: wrong language`);
    if (!drawn) continue;
    const body = html.slice(html.indexOf('<div id="root">'));
    const headings = (body.match(/<h1[\s>]/g) ?? []).length;
    if (headings !== 1) problems.push(`${path}: ${headings} <h1>, expected one`);
    // React writes these when part of a page did not finish: the text would be missing.
    if (/<script|<template|<!--\$[?!]-->/.test(body)) problems.push(`${path}: unfinished content`);
    const twin = bodies.get(body);
    if (twin) problems.push(`${path}: same content as ${twin}`);
    bodies.set(body, path);
  }
  const known = new Set(expected.map(({ path }) => targetOf(path, dist)));
  for (const path of readdirSync(dist, { recursive: true }).map(String)) {
    if (path.endsWith("index.html") && !known.has(join(dist, path)))
      problems.push(`${path}: prerendered but not in the catalogue`);
  }
  return problems;
}

if (!process.env.PRERENDER_LIBRARY) {
  const files = await prerender({ dist: process.env.PRERENDER_DIST ?? DIST });
  process.stdout.write(`prerender: ${files.length} pages\n`);
  const problems = verify({ dist: process.env.PRERENDER_DIST ?? DIST });
  if (problems.length > 0) {
    process.stderr.write(`prerender: ${problems.length} problem(s)\n${problems.join("\n")}\n`);
    process.exit(1);
  }
}

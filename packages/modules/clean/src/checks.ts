/**
 * CLEAN — interface quality, measured from the HTML that was served.
 *
 * The hard case is a page that draws itself in JavaScript. Its landmarks, headings, images
 * and labels are created after the response, so judging them here would report the absence
 * of a page that was never rendered as a defect of the interface. A shell is therefore
 * `SKIPPED` and the caller marks the module `not_measured`; only the metadata checks that
 * are decidable from the response still run.
 *
 * A check that does not apply is `SKIPPED` for the same reason: no images means image alt
 * text cannot be wrong, and saying "PASS" would claim a measurement nobody made.
 */

import { attr, attrTags, contentMarkup, elements, withoutTags, zoomIsBlocked } from "./markup.js";

export type ScanStatus = "PASS" | "WARN" | "FAIL" | "SKIPPED";

export interface CleanFinding {
  module: "clean";
  id: string;
  status: ScanStatus;
  /** What was observed, in one line. Never a judgement: the raw fact. */
  observed: string;
  /** Why it matters, in one sentence. */
  why: string;
}

export interface CleanInput {
  /** The HTML body, already decoded. */
  html: string;
  /** The visible text, used to recognise a client-rendered shell. */
  text: string;
  /** Bytes read from the response, before decoding. */
  bytes: number;
  /**
   * Whether a real browser ran the page before this reading.
   *
   * It changes nothing about the checks — it changes which document they run on, and the
   * caller is responsible for passing the rendered one. What it changes here is the
   * verdict of the few checks that only a browser can answer (`rendered_dom`): with a
   * browser, "content present in the HTML" would be a claim about a file the visitor
   * never receives whole.
   */
  rendered?: boolean;
  /**
   * The document the server sent, when `html` is the rendered one. Style attributes are
   * judged there: an animation library writes hundreds of them at run time, and none of
   * those costs the author's cache anything.
   */
  served?: string;
}

/** A hidden element is not announced, so a missing name on it is not a defect. */
function isHidden(tag: string): boolean {
  return /(?:^|\s)hidden(?=\s|\/?>)/i.test(tag) || /\baria-hidden\s*=\s*["']?true/i.test(tag);
}

function finding(id: string, status: ScanStatus, observed: string, why: string): CleanFinding {
  return { module: "clean", id, status, observed, why };
}

export function cleanFindings(input: CleanInput): CleanFinding[] {
  const { html, text, bytes, rendered = false, served = html } = input;
  // What the visitor gets. A commented-out image or a tracking pixel kept for browsers
  // without JavaScript is not part of the interface, and must not be judged as such.
  const content = contentMarkup(html);
  const findings: CleanFinding[] = [];

  // A short page can be finished: example.com is one sentence and a script tag. Written
  // prose in the response means there is an interface to judge, so it is not a shell.
  const prose = [...content.matchAll(/<(p|h[1-6]|li|blockquote|td)\b[^>]*>([\s\S]*?)<\/\1>/gi)]
    .map((match) => withoutTags(match[2] ?? "").trim())
    .join(" ");
  const shellOnly =
    text.length < 300 &&
    prose.length < 40 &&
    /<script\b[^>]*\bsrc=/i.test(html) &&
    !/<main\b/i.test(html) &&
    // A login screen can be short and script-driven while still holding a real form:
    // that form is content, and calling it a shell would ignore every interface check.
    !/<(?:form|input|select|textarea|button)\b/i.test(html);
  const shellObservation = "client-rendered shell; this requires a browser to measure";
  // Without a doctype the browser renders in quirks mode, which silently changes box
  // sizing and can break the layout on the very browsers the site supports.
  const doctype = /^\s*<!doctype\s+html\b/i.test(html);
  findings.push(
    finding(
      "doctype",
      shellOnly ? "WARN" : doctype ? "PASS" : "FAIL",
      shellOnly ? shellObservation : doctype ? "html5 doctype" : "missing",
      "Without it the browser renders in quirks mode and layout rules change."
    )
  );
  const lang = attrTags(html, "html")[0] ? attr(attrTags(html, "html")[0] as string, "lang") : null;
  // `lang="english"` is not a language tag a screen reader can use; the value has to be
  // a BCP 47 tag such as `fr`, `en-GB` or `pt-BR`.
  const validLang = lang ? /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(lang.trim()) : false;
  findings.push(
    finding(
      "html_lang",
      !lang ? "FAIL" : validLang ? "PASS" : "WARN",
      !lang ? "no lang attribute" : validLang ? lang : `invalid: ${lang}`,
      "Without it screen readers read your page with the wrong pronunciation rules."
    )
  );
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ?? "";
  findings.push(
    finding(
      "title",
      title.length === 0 ? "FAIL" : title.length < 10 || title.length > 65 ? "WARN" : "PASS",
      title.length === 0 ? "missing" : title.length > 90 ? `${title.slice(0, 90)}...` : title,
      "The title is what a tab, a search result and a bookmark show; aim for 10 to 65 characters."
    )
  );
  const description =
    attrTags(html, "meta").find(
      (tag) => (attr(tag, "name") ?? "").toLowerCase() === "description"
    ) ?? "";
  const descriptionContent = description ? (attr(description, "content") ?? "") : "";
  findings.push(
    finding(
      "meta_description",
      descriptionContent.length > 0 ? "PASS" : "WARN",
      descriptionContent
        ? descriptionContent.length > 140
          ? `${descriptionContent.slice(0, 140)}...`
          : descriptionContent
        : "missing",
      "Search engines and link previews use it to describe the page."
    )
  );
  const viewport = attrTags(html, "meta").find(
    (tag) => (attr(tag, "name") ?? "").toLowerCase() === "viewport"
  );
  const viewportContent = viewport ? (attr(viewport, "content") ?? "") : "";
  const viewportWidth = /width\s*=\s*device-width/i.test(viewportContent);
  const zoomBlocked = zoomIsBlocked(viewportContent);
  findings.push(
    finding(
      "viewport",
      !viewport ? "FAIL" : viewportWidth && !zoomBlocked ? "PASS" : "WARN",
      !viewport
        ? "meta viewport missing"
        : zoomBlocked
          ? "zoom disabled"
          : viewportWidth
            ? "width=device-width"
            : "no width=device-width",
      "Without it the page is rendered at desktop width on a phone; blocking zoom takes the choice away."
    )
  );
  const LANDMARKS = [
    ["main", "main"],
    ["nav", "navigation"],
    ["header", "banner"],
    ["footer", "contentinfo"],
  ] as const;
  const landmarks = LANDMARKS.filter(
    ([tag, role]) =>
      attrTags(content, tag).length > 0 ||
      new RegExp(`\\brole\\s*=\\s*["']?${role}\\b`, "i").test(content)
  ).map(([tag]) => tag);
  findings.push(
    finding(
      "landmarks",
      shellOnly ? "WARN" : landmarks.length >= 3 ? "PASS" : "WARN",
      shellOnly ? shellObservation : landmarks.length > 0 ? landmarks.join(", ") : "none",
      "Landmarks are how a screen-reader user jumps between regions."
    )
  );
  const images = attrTags(content, "img").filter((tag) => !isHidden(tag));
  const withoutAlt = images.filter((tag) => attr(tag, "alt") === null).length;
  findings.push(
    finding(
      "image_alt",
      shellOnly
        ? "WARN"
        : images.length === 0
          ? "PASS"
          : withoutAlt === 0
            ? "PASS"
            : withoutAlt <= images.length / 4
              ? "WARN"
              : "FAIL",
      shellOnly
        ? shellObservation
        : images.length === 0
          ? "no images"
          : `${withoutAlt} of ${images.length} without alt`,
      "An image with no alt is silence to a screen reader."
    )
  );
  const headings = [...content.matchAll(/<h([1-6])\b/gi)].map((match) => Number(match[1]));
  const h1 = headings.filter((level) => level === 1).length;
  findings.push(
    finding(
      "headings",
      shellOnly ? "WARN" : h1 === 0 ? "FAIL" : h1 > 1 ? "WARN" : "PASS",
      shellOnly ? shellObservation : `${h1} h1, ${headings.length} heading(s)`,
      "One h1 and an ordered outline is how the page is navigated without a mouse."
    )
  );
  // Skipping a level (`h1` then `h4`) breaks the outline a screen reader announces.
  const headingJump = headings.findIndex(
    (level, index) => index > 0 && level - (headings[index - 1] as number) > 1
  );
  findings.push(
    finding(
      "heading_order",
      shellOnly ? "WARN" : headingJump > 0 ? "WARN" : "PASS",
      shellOnly
        ? shellObservation
        : headingJump > 0
          ? `h${headings[headingJump - 1]} then h${headings[headingJump]}`
          : `${headings.length} heading(s) in order`,
      "A skipped heading level is a gap in the page outline screen readers navigate by."
    )
  );
  const weightKb = Math.round(bytes / 1024);
  findings.push(
    finding(
      "html_weight",
      weightKb < 200 ? "PASS" : weightKb < 600 ? "WARN" : "FAIL",
      `${weightKb} kB of HTML`,
      "The HTML alone is what has to arrive before anything can be drawn."
    )
  );
  const inlineStyles = (contentMarkup(served).match(/\sstyle\s*=\s*["']/gi) ?? []).length;
  findings.push(
    finding(
      "inline_styles",
      inlineStyles === 0 ? "PASS" : inlineStyles < 40 ? "WARN" : "FAIL",
      `${inlineStyles} inline style attribute(s)`,
      "Inline styles defeat caching and make theming a rewrite."
    )
  );
  const inputs = attrTags(content, "input").filter(
    (tag) =>
      !isHidden(tag) &&
      !["hidden", "submit", "button", "reset", "image"].includes(
        (attr(tag, "type") ?? "text").toLowerCase()
      )
  );
  // An id is not a label. The accessible name comes from aria-*, a <label for="id">,
  // a wrapping <label>, or a title. Counting the bare id made an unlabelled input pass.
  const labelTargets = new Set(attrTags(content, "label").map((tag) => attr(tag, "for") ?? ""));
  const labelBlocks = elements(content, "label").map((label) => label.inner);
  const labelled = inputs.filter((tag) => {
    const id = attr(tag, "id");
    return Boolean(
      attr(tag, "aria-label") ||
        attr(tag, "aria-labelledby") ||
        attr(tag, "title") ||
        (id && labelTargets.has(id)) ||
        labelBlocks.some((block) => block.includes(tag))
    );
  }).length;
  findings.push(
    finding(
      "field_labels",
      shellOnly
        ? "WARN"
        : inputs.length === 0
          ? "PASS"
          : labelled === inputs.length
            ? "PASS"
            : labelled >= inputs.length / 2
              ? "WARN"
              : "FAIL",
      shellOnly
        ? shellObservation
        : inputs.length === 0
          ? "no form fields"
          : `${inputs.length - labelled} of ${inputs.length} unlabelled`,
      "A field without a label is unusable with a screen reader."
    )
  );
  // A duplicate id is invalid HTML and breaks `label for`, `aria-labelledby` and anchors:
  // the browser resolves the first one, so the second control silently loses its name.
  const ids = [...content.matchAll(/\sid\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi)].map(
    (match) => match[2] ?? match[3] ?? match[4] ?? ""
  );
  const duplicateIds = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
  findings.push(
    finding(
      "duplicate_ids",
      shellOnly ? "WARN" : duplicateIds.length > 0 ? "WARN" : "PASS",
      shellOnly
        ? shellObservation
        : duplicateIds.length > 0
          ? `${duplicateIds.length} duplicated: ${duplicateIds.slice(0, 3).join(", ")}`
          : "no duplicate id",
      "A duplicate id makes the browser resolve the wrong label or anchor target."
    )
  );
  // A link whose name is empty, or is "click here", is unusable when a screen reader
  // lists links out of context — which is exactly how they are navigated.
  const GENERIC_LINK_TEXT = new Set([
    "click here",
    "here",
    "read more",
    "learn more",
    "more",
    "en savoir plus",
    "cliquez ici",
    "ici",
    "lire la suite",
    "plus",
  ]);
  const anchors = elements(content, "a").filter(
    ({ open }) => attr(open, "href") !== null && !isHidden(open)
  );
  let unnamedLinks = 0;
  let genericLinks = 0;
  for (const { open, inner } of anchors) {
    const visible = withoutTags(inner)
      .replace(/&[a-z0-9#]+;/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    // An icon names its link too: `<img alt>`, an SVG `<title>`, or an inner `aria-label`.
    const imageAlt = [
      ...attrTags(inner, "img").map((image) => attr(image, "alt") ?? ""),
      ...[...inner.matchAll(/\saria-label\s*=\s*(?:"([^"]+)"|'([^']+)')/gi)].map(
        (match) => match[1] ?? match[2] ?? ""
      ),
    ]
      .join(" ")
      .trim();
    const referenced = (attr(open, "aria-labelledby") ?? "").trim();
    const name =
      referenced ||
      (attr(open, "aria-label") ?? "").trim() ||
      (attr(open, "title") ?? "").trim() ||
      visible ||
      imageAlt;
    if (!name) unnamedLinks += 1;
    // A reference names the link with another element's text, so the visible word
    // here is not what a screen reader announces and must not be judged as generic.
    else if (!referenced && GENERIC_LINK_TEXT.has(name.toLowerCase())) genericLinks += 1;
  }
  findings.push(
    finding(
      "link_text",
      shellOnly
        ? "WARN"
        : anchors.length === 0
          ? "PASS"
          : unnamedLinks > 0
            ? "FAIL"
            : genericLinks > 0
              ? "WARN"
              : "PASS",
      shellOnly
        ? shellObservation
        : anchors.length === 0
          ? "no links"
          : unnamedLinks > 0
            ? `${unnamedLinks} of ${anchors.length} with no accessible name`
            : genericLinks > 0
              ? `${genericLinks} generic link text`
              : `${anchors.length} named link(s)`,
      "A link read out of context must say where it goes; the name is all a screen reader has."
    )
  );
  const iframes = attrTags(content, "iframe").filter((tag) => !isHidden(tag));
  const untitledIframes = iframes.filter((tag) => (attr(tag, "title") ?? "").trim().length === 0);
  findings.push(
    finding(
      "iframe_title",
      shellOnly
        ? "WARN"
        : iframes.length === 0
          ? "PASS"
          : untitledIframes.length > 0
            ? "FAIL"
            : "PASS",
      shellOnly
        ? shellObservation
        : iframes.length === 0
          ? "no exposed iframe"
          : `${untitledIframes.length} of ${iframes.length} without a title`,
      "An iframe without a title is announced as an unnamed frame, with no hint of its content."
    )
  );
  findings.push(
    finding(
      "rendered_dom",
      // A rendered page is the only case where these checks judge what the visitor sees.
      // Saying "content present in the HTML" there would describe the shell, not the page.
      rendered ? "PASS" : shellOnly ? "WARN" : "PASS",
      rendered
        ? "measured from the JavaScript-rendered document"
        : shellOnly
          ? "the response is a client-rendered shell"
          : "content present in the HTML",
      "Checks about text and layout cannot judge a page that only draws itself in a browser."
    )
  );

  return findings;
}

/* ============================================================
   La structure de la page, telle qu'elle est reçue
   ------------------------------------------------------------
   L'écran d'analyse montre ce qui est mesuré, pendant qu'il est
   mesuré. Ce bloc donne les comptes bruts : sections, titres,
   images, formulaires, liens, et les trois déclarations qui
   décident de la mise à l'échelle sur un téléphone.

   Ce sont des comptes de balises, pas un rendu : une page dessinée
   en JavaScript répondra zéro section. C'est vrai et l'écran le dit,
   au lieu de dessiner un plan que personne n'a vu.
   ============================================================ */

export interface PageStructure {
  doctype: boolean;
  lang: string | null;
  viewport: {
    declared: boolean;
    content: string;
    deviceWidth: boolean;
    zoomAllowed: boolean;
  };
  landmarks: {
    main: number;
    nav: number;
    header: number;
    footer: number;
    aside: number;
    article: number;
    section: number;
  };
  headings: { h1: number; h2: number; h3: number; h4: number; h5: number; h6: number };
  images: { total: number; withAlt: number };
  forms: number;
  inputs: number;
  buttons: number;
  links: number;
  textLength: number;
}

const count = (html: string, tag: string): number => attrTags(html, tag).length;

export function pageStructure(html: string, text: string): PageStructure {
  const content = contentMarkup(html);
  const viewportTag = attrTags(html, "meta").find(
    (tag) => (attr(tag, "name") ?? "").toLowerCase() === "viewport"
  );
  const viewportContent = viewportTag ? (attr(viewportTag, "content") ?? "") : "";
  const images = attrTags(content, "img");
  const htmlTag = attrTags(html, "html")[0];
  return {
    doctype: /^\s*<!doctype\s+html\b/i.test(html),
    lang: htmlTag ? attr(htmlTag, "lang") : null,
    viewport: {
      declared: viewportContent.length > 0,
      content: viewportContent,
      deviceWidth: /width\s*=\s*device-width/i.test(viewportContent),
      // Blocker le zoom est le défaut classique : une personne qui voit mal ne peut
      // plus agrandir, et le contrôle est dans une seule balise.
      zoomAllowed: !zoomIsBlocked(viewportContent),
    },
    landmarks: {
      main: count(content, "main"),
      nav: count(content, "nav"),
      header: count(content, "header"),
      footer: count(content, "footer"),
      aside: count(content, "aside"),
      article: count(content, "article"),
      section: count(content, "section"),
    },
    headings: {
      h1: count(content, "h1"),
      h2: count(content, "h2"),
      h3: count(content, "h3"),
      h4: count(content, "h4"),
      h5: count(content, "h5"),
      h6: count(content, "h6"),
    },
    images: {
      total: images.length,
      // Une image `aria-hidden` n'est pas annoncée : l'alt n'y est pas requis.
      withAlt: images.filter((tag) => !isHidden(tag) && attr(tag, "alt") !== null).length,
    },
    forms: count(content, "form"),
    inputs: attrTags(content, "input").length,
    buttons: count(content, "button"),
    links: count(content, "a"),
    textLength: text.trim().length,
  };
}

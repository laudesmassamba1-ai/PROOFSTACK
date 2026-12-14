/**
 * Reading tags out of HTML text.
 *
 * Two habits of real pages broke a naive `<tag[^>]*>`: utility classes contain `>`
 * (`class="[&>svg]:size-4"`), which cut the tag before its `alt` or its `href`, and comments,
 * scripts and `noscript` blocks contain tags nobody ever sees.
 */

/** Everything up to the real end of a tag: a `>` inside quotes does not close it. */
const REST = `(?:"[^"]*"|'[^']*'|[^'">])*>`;

const UNSEEN = new RegExp(
  `<!--[\\s\\S]*?-->|<(script|style|template|noscript)\\b${REST}[\\s\\S]*?</\\1\\s*>`,
  "gi"
);

/** The document without what a visitor never gets: comments, scripts, styles, templates. */
export function contentMarkup(html: string): string {
  return html.replace(UNSEEN, " ");
}

export function attrTags(html: string, tag: string): string[] {
  return [...html.matchAll(new RegExp(`<${tag}\\b${REST}`, "gi"))].map((match) => match[0]);
}

/** Elements with their content. Nesting of the same tag is not followed. */
export function elements(html: string, tag: string): { open: string; inner: string }[] {
  return [...html.matchAll(new RegExp(`(<${tag}\\b${REST})([\\s\\S]*?)</${tag}\\s*>`, "gi"))].map(
    (match) => ({ open: match[1] ?? "", inner: match[2] ?? "" })
  );
}

/** An attribute's value, `""` when it is written without one, `null` when it is absent. */
export function attr(tag: string, name: string): string | null {
  const wanted = name.toLowerCase();
  const body = tag.replace(/^<[^\s/>]+/, "");
  for (const match of body.matchAll(
    /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g
  )) {
    if (match[1]?.toLowerCase() === wanted) return match[2] ?? match[3] ?? match[4] ?? "";
  }
  return null;
}

/** Text without its tags, whatever the attributes contain. */
export function withoutTags(html: string): string {
  return html.replace(new RegExp(`</?[a-z!]${REST}`, "gi"), " ");
}

/** Whether a viewport declaration stops a person from enlarging the page to 200 %. */
export function zoomIsBlocked(viewport: string): boolean {
  if (/user-scalable\s*=\s*(?:no|0)\b/i.test(viewport)) return true;
  const limit = viewport.match(/maximum-scale\s*=\s*([\d.]+)/i)?.[1];
  return limit !== undefined && Number(limit) < 2;
}

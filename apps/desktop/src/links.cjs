/**
 * Which addresses the window may open itself, and which go to the person's own browser.
 *
 * Compared on the parsed origin, never on the start of the text: the engine's address is
 * also the start of `http://127.0.0.1:7317@another.host/`, which is a page of another host.
 */

function parse(url) {
  try {
    return new URL(String(url));
  } catch {
    return null;
  }
}

/** A page served by the local engine of this window. */
function isEngineUrl(url, port) {
  const parsed = parse(url);
  return parsed !== null && !parsed.username && parsed.origin === `http://127.0.0.1:${port}`;
}

/** What may be handed to the system: web pages and mail, never a file or a program. */
function isExternalUrl(url) {
  const parsed = parse(url);
  return parsed !== null && ["http:", "https:", "mailto:"].includes(parsed.protocol);
}

/** A session only works on the server that issued it. */
function sameServer(first, second) {
  const a = parse(first);
  const b = parse(second);
  return a !== null && b !== null && a.origin === b.origin;
}

module.exports = { isEngineUrl, isExternalUrl, sameServer };

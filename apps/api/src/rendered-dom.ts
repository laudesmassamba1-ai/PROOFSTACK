/** Collect the top document and every same-origin iframe into one HTML string. */
export const RENDERED_DOM_SCRIPT = `(() => {
  // outerHTML never includes the doctype (it sits outside the root element), and a page
  // measured without it would be reported as quirks-mode. Rebuild the real document.
  const doctype = document.doctype
    ? '<!DOCTYPE ' + document.doctype.name + (document.doctype.publicId ? ' PUBLIC "' + document.doctype.publicId + '"' : '') + (document.doctype.systemId ? ' "' + document.doctype.systemId + '"' : '') + '>'
    : '';
  const parts = [doctype + document.documentElement.outerHTML];
  for (const frame of Array.from(document.querySelectorAll('iframe'))) {
    try {
      const doc = frame.contentDocument;
      if (doc && doc.documentElement) parts.push(doc.documentElement.outerHTML);
    } catch {
      // A cross-origin frame is not ours to read; the report must not claim it.
    }
  }
  return {
    html: parts.join('\\n'),
    url: location.href,
    readyState: document.readyState,
  };
})()`;

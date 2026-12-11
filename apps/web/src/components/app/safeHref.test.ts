import { describe, expect, it } from "vitest";
import { isExternalHref, safeHref } from "./safeHref.js";

/**
 * The chat renders links straight from model output, which is fed by crawled pages,
 * imported files and run reports. A scheme that is not a web page must never become an
 * `href`: `javascript:` runs in this origin with the visitor's session, `data:` can carry
 * a whole page, `vbscript:` still runs in old engines.
 */

const BASE = "https://proofcore.online/app/ai";

describe("safeHref", () => {
  it("accepts real web destinations", () => {
    expect(safeHref("https://example.com/a?b=1", BASE)).toBe("https://example.com/a?b=1");
    expect(safeHref("http://example.com/", BASE)).toBe("http://example.com/");
  });

  it("refuses every scripting scheme, in any spelling", () => {
    for (const raw of [
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      " javascript:alert(1) ",
      "jav\tascript:alert(1)",
      "vbscript:msgbox(1)",
      "data:text/html,<script>alert(1)</script>",
      "blob:https://proofcore.online/uuid",
      "file:///etc/passwd",
    ]) {
      expect(safeHref(raw, BASE)).toBeNull();
    }
  });

  it("keeps on-site links on-site", () => {
    expect(safeHref("/app/projects", BASE)).toBe("https://proofcore.online/app/projects");
    expect(safeHref("#section", BASE)).toBe("https://proofcore.online/app/ai#section");
    expect(isExternalHref("/app/projects", BASE)).toBe(false);
    expect(isExternalHref("https://proofcore.online/app/x", BASE)).toBe(false);
  });

  it("resolves a protocol-relative link to https instead of inheriting the scheme", () => {
    expect(safeHref("//example.com/a", BASE)).toBe("https://example.com/a");
  });

  it("treats a bare host as the site it names, never as a path to script", () => {
    expect(safeHref("example.com/docs", BASE)).toBe("https://example.com/docs");
  });

  it("drops an empty target", () => {
    expect(safeHref("", BASE)).toBeNull();
    expect(safeHref("   ", BASE)).toBeNull();
  });

  it("marks a link that leaves the site", () => {
    expect(isExternalHref("https://example.com/", BASE)).toBe(true);
  });
});

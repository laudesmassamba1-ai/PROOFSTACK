import { describe, expect, it } from "vitest";
import { failFindings } from "../src/checks.js";

/** Verdicts a correct page used to receive. Each case is a page that does the right thing. */
const run = (html: string, headers: [string, string][] = [], text = "") => {
  const findings = failFindings({
    html: `<!doctype html><html lang="fr"><body>${html}</body></html>`,
    headers: new Headers(headers),
    url: new URL("https://shop.example/"),
    text,
  });
  return (id: string) => {
    const found = findings.find((item) => item.id === id);
    return `${found?.status} ${found?.observed}`;
  };
};

describe("FAIL — a correct page is not accused", () => {
  it("does not call a link, an SVG namespace or a JSON-LD context a mixed resource", () => {
    const of = run(`<a href="http://ancien.example/">lien</a>
      <svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>
      <link rel="canonical" href="http://shop.example/">
      <script type="application/ld+json">{"@context":"http://schema.org"}</script>`);
    expect(of("mixed_content")).toMatch(/^PASS/);
  });

  it("still finds what the browser really requests over http", () => {
    for (const html of [
      '<script src="http://cdn.example/a.js"></script>',
      '<link rel="stylesheet" href="http://cdn.example/a.css">',
      '<img srcset="http://cdn.example/a.png 2x">',
      '<div style="background:url(http://cdn.example/a.png)"></div>',
      '<form action="http://other.example/send"></form>',
    ]) {
      expect(run(html)("mixed_content"), html).toMatch(/^FAIL 1 /);
    }
  });

  it("ignores 'unsafe-inline' when a nonce makes every modern browser ignore it", () => {
    const nonce = "script-src 'nonce-abc' 'strict-dynamic' 'unsafe-inline' https:";
    expect(run("", [["content-security-policy", nonce]])("csp")).toMatch(/^PASS/);
    const plain = "script-src 'self' 'unsafe-inline'";
    expect(run("", [["content-security-policy", plain]])("csp")).toMatch(/^WARN/);
    // A nonce does not excuse eval.
    const evil = "script-src 'nonce-abc' 'unsafe-eval'";
    expect(run("", [["content-security-policy", evil]])("csp")).toMatch(/^WARN/);
  });

  it("does not demand HttpOnly from a cookie that scripts are meant to read", () => {
    const readable = "XSRF-TOKEN=a; Path=/; Secure; SameSite=Lax";
    expect(run("", [["set-cookie", readable]])("cookie_flags")).toMatch(/^PASS/);
    const session = "sid=a; Path=/; Secure; SameSite=Lax";
    expect(run("", [["set-cookie", session]])("cookie_flags")).toBe("FAIL missing HttpOnly");
  });

  it("reports a Google browser key as a thing to restrict, not as a leaked secret", () => {
    const key = `<script>const k="AIza${"a".repeat(35)}"</script>`;
    expect(run(key)("secrets_in_html")).toMatch(/^WARN/);
    expect(run(key)("secrets_in_html")).not.toContain("aaaa");
  });

  it("does not take an article about errors, or a metro line, for a leak", () => {
    const of = (text: string) => run("", [], text)("error_disclosure");
    expect(of("Read the stack trace to find the bug. Change at Nation on line 2.")).toMatch(
      /^PASS/
    );
    expect(of("Warning: Undefined variable $x in /var/www/index.php on line 12")).toMatch(/^WARN/);
    expect(of("Traceback (most recent call last): File app.py, line 3")).toMatch(/^WARN/);
  });
});

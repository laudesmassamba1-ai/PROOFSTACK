import { describe, expect, it } from "vitest";
import {
  authorizationFindings,
  devopsFindings,
  passiveRuntimeFindings,
  readApiSurface,
  surfaceFindings,
} from "../src/probes.js";

describe("offense probes", () => {
  it("reads API routes and separates third-party hosts from fonts", () => {
    const surface = readApiSurface(
      [
        {
          url: "https://site.test/app.js",
          text: 'fetch("/api/users"); fetch("/api/admin/export"); const g="https://fonts.googleapis.com/css"; fetch("https://analytics.example/collect");',
        },
      ],
      "https://site.test"
    );
    expect(surface.paths).toContain("/api/users");
    expect(surface.paths).toContain("/api/admin/export");
    expect(surface.thirdParty).toEqual(["analytics.example"]);
    expect(surface.bundles).toBe(1);
  });

  it("keeps catalogue links out of the third-party call surface", () => {
    const surface = readApiSurface(
      [
        {
          url: "https://site.test/app.js",
          text: 'const films = ["https://www.netflix.com/title/1", "https://www.youtube.com/watch?v=abc"]; fetch("https://auth.example/session");',
        },
      ],
      "https://site.test"
    );
    expect(surface.thirdParty).toEqual(["auth.example"]);
    expect(surface.contentHosts).toContain("www.netflix.com");
    expect(surface.contentHosts).toContain("www.youtube.com");
  });

  it("does not count a plain link as a third-party call", () => {
    // Regression: example.com's bundle carries `href=https://iana.org/help/...` — a
    // documentation link. Counting it as a network call reported a host the page never
    // contacts, which is a false positive on the most-scanned page on the web.
    const surface = readApiSurface(
      [
        {
          url: "https://site.test/s.js",
          text: 'document.body.insertAdjacentHTML("beforeend","<a href=https://iana.org/help/example-domain>x</a>"); fetch("https://api.site.test/session");',
        },
      ],
      "https://site.test"
    );
    expect(surface.thirdParty).not.toContain("iana.org");
    expect(surface.contentHosts).toContain("iana.org");
  });

  it("still counts a script src as a real load", () => {
    const surface = readApiSurface(
      [
        {
          url: "https://site.test/s.js",
          text: 'const s = "<script src=https://cdn.example/lib.js></script>";',
        },
      ],
      "https://site.test"
    );
    expect(surface.thirdParty).toContain("cdn.example");
  });

  it("marks an unreadable bundle as a warning, never a pass", () => {
    const [finding] = surfaceFindings(
      { paths: [], absolute: [], thirdParty: [], bundles: 0 },
      "<html></html>"
    );
    expect(finding?.id).toBe("api_surface_read");
    expect(finding?.status).toBe("WARN");
  });

  it("names an unlinked privileged route", () => {
    const findings = surfaceFindings(
      {
        paths: ["/api/admin/export"],
        absolute: [],
        thirdParty: [],
        bundles: 1,
      },
      "<html>no admin link here</html>"
    );
    expect(findings.find((finding) => finding.id === "privileged_routes")?.status).toBe("WARN");
  });

  it("reads build metadata without touching the network", () => {
    const headers = new Headers({ server: "Vercel", "x-vercel-id": "cdg1::abc" });
    const findings = passiveRuntimeFindings({
      html: '<script>window.__ENV__ = { VITE_API_KEY: "secret-value" }</script>',
      headers,
    });
    expect(findings.find((finding) => finding.id === "build_fingerprint")?.status).toBe("WARN");
    expect(findings.find((finding) => finding.id === "build_env_in_html")?.status).toBe("WARN");
  });

  it("flags an exposed source map and a served .env", () => {
    const findings = devopsFindings({
      html: "",
      headers: new Headers(),
      paths: [
        { path: "/app.js.map", status: 200, contentType: "application/json" },
        { path: "/.env", status: 200, contentType: "text/plain" },
      ],
    });
    expect(findings.find((finding) => finding.id === "source_maps")?.status).toBe("WARN");
    expect(findings.find((finding) => finding.id === "config_exposure")?.status).toBe("FAIL");
  });

  it("compares authorization statuses without reading bodies", () => {
    const [finding] = authorizationFindings([
      { path: "/api/admin/users", status: 401 },
      { path: "/api/admin/export", status: 200 },
    ]);
    expect(finding?.id).toBe("auth_consistency");
    expect(finding?.status).toBe("WARN");
  });

  it("does not report a pass when no probe answered", () => {
    const [finding] = authorizationFindings([{ path: "/api", status: null }]);
    expect(finding?.status).toBe("WARN");
    expect(finding?.observed).toContain("no authenticated probe answered");
  });
});

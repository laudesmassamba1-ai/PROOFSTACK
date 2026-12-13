import { describe, expect, it } from "vitest";
import { auditLocalFiles, isTextFile } from "./localAudit.js";

/**
 * L'analyse de fichiers locaux doit dire la vérité sur ce qu'elle a lu, et rien de plus.
 * Ces tests tiennent les trois promesses de l'écran : aucun réseau, aucun faux positif
 * silencieux, et chaque constat nomme le fichier qui le porte.
 */

describe("analyse de fichiers locaux", () => {
  it("trouve les secrets et nomme la ligne", () => {
    const report = auditLocalFiles([
      {
        path: "src/config.ts",
        text: "const key = 'sk_live_abcdefghijklmnop';\nexport default key;\n",
      },
    ]);
    expect(report.findings.map((item) => item.id)).toContain("fail:stripe_live_key");
    const finding = report.findings.find((item) => item.id === "fail:stripe_live_key");
    expect(finding?.path).toBe("src/config.ts");
    expect(finding?.line).toBe(1);
    expect(report.blocked).toBe(true);
  });

  it("signale un fichier d'environnement présent", () => {
    const report = auditLocalFiles([{ path: ".env", text: "API_URL=https://example.com\n" }]);
    expect(report.findings.map((item) => item.id)).toContain("fail:env_file");
    // Un modèle d'exemple n'est pas un secret.
    const example = auditLocalFiles([{ path: ".env.example", text: "API_URL=\n" }]);
    expect(example.findings.map((item) => item.id)).not.toContain("fail:env_file");
  });

  it("juge une page HTML sur ce qu'elle contient vraiment", () => {
    const report = auditLocalFiles([
      {
        path: "public/index.html",
        text: [
          "<!doctype html>",
          "<html>",
          "<head><title>Test</title></head>",
          "<body>",
          '<img src="logo.png">',
          '<script src="http://cdn.example.com/app.js"></script>',
          "</body>",
          "</html>",
        ].join("\n"),
      },
    ]);
    const ids = report.findings.map((item) => item.id);
    expect(ids).toContain("clean:html_lang");
    expect(ids).toContain("clean:viewport");
    expect(ids).toContain("clean:headings");
    expect(ids).toContain("clean:image_alt");
    expect(ids).toContain("clean:mixed_content");
    const alt = report.findings.find((item) => item.id === "clean:image_alt");
    expect(alt?.line).toBe(5);
  });

  it("ne signale rien sur une page correcte", () => {
    const report = auditLocalFiles([
      {
        path: "public/index.html",
        text: [
          "<!doctype html>",
          '<html lang="fr">',
          '<head><meta name="viewport" content="width=device-width, initial-scale=1"></head>',
          "<body><h1>Bonjour</h1>",
          '<img src="logo.png" alt="Logo de la maison">',
          "</body>",
          "</html>",
        ].join("\n"),
      },
    ]);
    expect(report.findings).toHaveLength(0);
    expect(report.blocked).toBe(false);
  });

  it("ignore un binaire au lieu d'en faire du texte", () => {
    expect(isTextFile("image.png", "\u0000\u0001\u0002PNG")).toBe(false);
    const report = auditLocalFiles([{ path: "image.png", text: "\u0000\u0001\u0002PNG" }]);
    expect(report.filesSkipped).toBe(1);
    expect(report.filesRead).toBe(0);
    expect(report.findings).toHaveLength(0);
  });

  it("signale un eval et une commande interpolée", () => {
    const report = auditLocalFiles([
      { path: "src/run.ts", text: "const run = (code: string) => eval(code);" },
      // La chaîne doit contenir littéralement `${dir}` : c'est la règle testée.
      // biome-ignore lint/suspicious/noTemplateCurlyInString: forme exacte de l'injection
      { path: "src/ops.ts", text: "const out = execSync(`rm -rf ${dir}`);" },
    ]);
    const ids = report.findings.map((item) => item.id);
    expect(ids).toContain("offense:eval");
    expect(ids).toContain("offense:shell_interpolation");
  });

  it("signale un package.json illisible", () => {
    const report = auditLocalFiles([{ path: "package.json", text: "{ name: 'x', }" }]);
    expect(report.findings.map((item) => item.id)).toContain("exit:package_json_invalid");
  });

  it("compte ce qui a été lu et ce qui a été trouvé", () => {
    const report = auditLocalFiles([
      { path: "a.html", text: "<html></html>" },
      { path: "b.bin", text: "\u0000\u0000" },
      { path: ".env", text: "TOKEN=abc\n" },
    ]);
    expect(report.filesRead).toBe(2);
    expect(report.filesSkipped).toBe(1);
    expect(report.totals.fail).toBeGreaterThanOrEqual(1);
    expect(report.totals.fail).toBe(
      report.findings.filter((item) => item.status === "FAIL").length
    );
  });
});

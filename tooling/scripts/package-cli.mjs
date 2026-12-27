#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { chmod, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
/**
 * Build a self-contained, globally installable PROOFCORE CLI.
 *
 * The workspace packages are ESM and reference each other with `workspace:*`.
 * Publishing them one by one would make `npm install -g` depend on twelve separate
 * releases. This script bundles the CLI and every workspace/runtime dependency into
 * one ESM file, then writes a minimal package manifest with no dependencies.
 *
 * Usage:
 *   node tooling/scripts/package-cli.mjs
 *   pnpm cli:package
 */
import { build } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const cliDir = join(root, "packages/cli");
const releaseDir = join(cliDir, "release");
const artifactsDir = join(root, "artifacts");
const cliPackage = JSON.parse(await readFile(join(cliDir, "package.json"), "utf8"));
const version = cliPackage.version;

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: "inherit", env: process.env });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed with exit code ${result.status}`);
  }
}

console.log("PROOFCORE CLI — build standalone release");

// Build every workspace package first: esbuild resolves @proofcore/* through the
// package `main` fields, so their dist files must exist and match the source.
run(process.execPath, [join(root, "tooling/scripts/build.mjs")], root);

await rm(releaseDir, { recursive: true, force: true });
await mkdir(releaseDir, { recursive: true });
await mkdir(artifactsDir, { recursive: true });

const bundlePath = join(releaseDir, "proofcore.js");
await build({
  absWorkingDir: root,
  entryPoints: [join(cliDir, "src/index.ts")],
  outfile: bundlePath,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  legalComments: "inline",
  logLevel: "info",
});
await chmod(bundlePath, 0o755);

await cp(join(root, "LICENSE"), join(releaseDir, "LICENSE"));
await writeFile(
  join(releaseDir, "README.md"),
  `# PROOFCORE

Vérifie un site ou une application, et dit quoi corriger : sécurité, interface, paiement,
langues, exports.

\`\`\`bash
npm install -g proofcore
proofcore scan https://exemple.fr
\`\`\`

Chaque point à corriger est donné avec ce qui a été constaté et la correction à faire.
\`proofcore explain fail:csp\` explique un contrôle, sans compte ni IA.

| Commande | Ce qu'elle fait |
| --- | --- |
| \`proofcore\` | ouvre la console interactive |
| \`proofcore scan <url> --crawl\` | vérifie tout le site |
| \`proofcore init\`, \`doctor\`, \`test\` | teste votre propre application |
| \`proofcore agent "demande"\` | lit, modifie et teste votre code |
| \`proofcore login\` | relie le terminal à votre compte proofcore.online |
| \`proofcore help --all\` | toutes les commandes |

Codes de sortie : 0 rien à corriger, 1 défaut trouvé, 2 erreur, 3 annulé, 64 commande mal
écrite. Un contrôle non exécuté n'est jamais compté comme réussi.

Node.js 22.18 ou plus récent. Aucune dépendance à installer.

## English

Checks a site or an application and says what to fix. Set \`PROOFCORE_LANG=en\` to read every
command in English.

\`\`\`bash
PROOFCORE_LANG=en proofcore scan https://example.com
\`\`\`
`,
  "utf8"
);

await writeFile(
  join(releaseDir, "package.json"),
  `${JSON.stringify(
    {
      // Unscoped name: `npm i -g proofcore` with no npm org prerequisite. The
      // workspace package stays @proofcore/cli internally; this is the public face.
      name: "proofcore",
      version,
      description: cliPackage.description,
      license: "MPL-2.0",
      type: "module",
      bin: { proofcore: "proofcore.js" },
      files: ["proofcore.js", "README.md", "LICENSE"],
      engines: { node: ">=22.18.0" },
      publishConfig: { access: "public" },
      keywords: ["proofcore", "testing", "quality", "reliability", "cli", "e2e"],
      repository: { type: "git", url: "git+https://github.com/laudesmassamba1-ai/PROOFSTACK.git" },
      homepage: "https://proofcore.online",
      author: "PROOFCORE <laudesmassamba1-ai@users.noreply.github.com>",
    },
    null,
    2
  )}\n`,
  "utf8"
);

const npm = process.platform === "win32" ? "npm.cmd" : "npm";
run(npm, ["pack", "--pack-destination", artifactsDir], releaseDir);

const tarball = join(artifactsDir, `proofcore-${version}.tgz`);
console.log(`\nCreated ${tarball}`);
console.log(`Install: npm install -g ${tarball}`);

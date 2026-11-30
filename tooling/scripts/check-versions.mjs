/**
 * Version consistency, checked instead of assumed.
 *
 * PROOFCORE has two cycles on purpose: the SaaS monorepo (private, 0.1.x) and the
 * shipped CLI + desktop app (0.6.x). They may differ from each other, but the CLI and
 * the desktop app are released together and the API's release manifest names the last
 * CLI release it verified. A silent drift between those three is how a download page
 * advertises one version while the binary answers another.
 *
 *   node tooling/scripts/check-versions.mjs
 *
 * Exit code 1 on drift, with the files that disagree.
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = process.env.PROOFCORE_ROOT
  ? resolve(process.env.PROOFCORE_ROOT)
  : resolve(fileURLToPath(new URL("../..", import.meta.url)));

const readJson = (relative) => JSON.parse(readFileSync(join(root, relative), "utf8"));

const cli = readJson("packages/cli/package.json");
const desktop = readJson("apps/desktop/package.json");
const monorepo = readJson("package.json");
const manifestSource = readFileSync(join(root, "apps/api/src/release-manifest.ts"), "utf8");
const manifestTag = manifestSource.match(/\btag:\s*"v?([^"]+)"/)?.[1] ?? null;

const products = [
  ["packages/cli/package.json", cli.version],
  ["apps/desktop/package.json", desktop.version],
];
const drift = products.filter(([, version]) => version !== cli.version);

if (drift.length > 0) {
  console.error("version drift: the CLI and the desktop app ship together");
  for (const [file, version] of products) console.error(`  ${file}: ${version}`);
  process.exit(1);
}

if (manifestTag !== null && manifestTag !== cli.version) {
  console.error(
    `release manifest names v${manifestTag}, but the CLI is ${cli.version} — refresh it with \`pnpm releases:sync\``
  );
  process.exit(1);
}

console.log(
  `versions ok: cli ${cli.version}, desktop ${desktop.version}, saas ${monorepo.version}, manifest ${manifestTag ? `v${manifestTag}` : "none"}`
);

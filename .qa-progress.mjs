/**
 * Preuve navigateur de la console de progression.
 *
 *   node .qa-progress.mjs
 *
 * Ce que ce script vérifie, dans un vrai Chromium :
 *   1. un compte neuf voit une série à 0 et huit badges verrouillés — aucun
 *      chiffre de démonstration ;
 *   2. après cinq jours d'exécutions réelles écrites dans la base de dev, la
 *      console affiche la série, les points, le niveau et les badges attendus,
 *      aux valeurs exactes calculées par le serveur ;
 *   3. la même bande tient à 390 px, sans débordement ;
 *   4. avec des valeurs extrêmes (400 exécutions, 999 999 cases, un nom
 *      d'espace de travail très long), rien ne déborde et le palier maximal
 *      s'affiche — le cas que les données de démonstration masquent.
 *
 * Les lignes sont écrites directement dans la base de développement : le calcul
 * et la route sont prouvés par `apps/api/test/progress.test.ts`, ce script
 * prouve le rendu. Il échoue si l'un des textes attendus n'est pas à l'écran.
 */
import { DatabaseSync } from "node:sqlite";
import { chromium } from "@playwright/test";

const BASE = "http://localhost:5173";
const DB_PATH = "apps/api/.proofcore/api.db";
const modules = ["world", "flow", "exit", "fail", "clean", "offense"];

const failures = [];
const check = (condition, message) => {
  if (!condition) failures.push(message);
  console.log(`${condition ? "OK  " : "FAIL"} ${message}`);
};

const db = new DatabaseSync(DB_PATH);
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const consoleErrors = [];
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text().slice(0, 180));
});

// ── 1. compte d'essai ────────────────────────────────────────────────────────
// Un compte fixe, pas un compte par exécution : l'inscription est limitée par
// IP dans le produit (429 trop de comptes), et une preuve qui contourne cette
// limite ne prouverait pas le produit. On se connecte, et on n'inscrit que si
// le compte n'existe pas encore.
const known = db
  .prepare(
    "SELECT u.email AS email FROM users u WHERE u.email LIKE 'qa-progress-%' ORDER BY u.created_at DESC LIMIT 1"
  )
  .get();
const email = known?.email ?? `qa-progress-${Date.now()}@example.com`;
const password = "mot-de-passe-QA-2026";
await page.goto(`${BASE}/signin`, { waitUntil: "load" });
await page.fill('input[name="email"]', email);
await page.fill('input[name="password"]', password);
await Promise.all([
  page.waitForURL(/\/app/, { timeout: 15_000 }).catch(() => {}),
  page.click('button[type="submit"]'),
]);

if (!/\/app/.test(page.url())) {
  await page.goto(`${BASE}/signup`, { waitUntil: "load" });
  await page.fill('input[name="name"]', "Camille Vasseur");
  await page.fill('input[name="workspace"]', "Atelier Vasseur");
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', password);
  await Promise.all([
    page.waitForURL(/\/app/, { timeout: 30_000 }),
    page.click('button[type="submit"]'),
  ]);
}

await context.storageState({ path: "/tmp/progress-state.json" });

const workspace = db
  .prepare(
    `SELECT w.id AS id FROM workspaces w
     JOIN workspace_members m ON m.workspace_id = w.id
     JOIN users u ON u.id = m.user_id
     WHERE u.email = ?`
  )
  .get(email);
check(Boolean(workspace?.id), `espace de travail disponible (${workspace?.id ?? "aucun"})`);
// Le compte est réutilisé : on repart de zéro pour que « compte neuf » soit vrai.
db.prepare("DELETE FROM test_runs WHERE workspace_id = ?").run(workspace.id);

const readConsole = async () =>
  page.evaluate(() => {
    const text = (selector) => document.querySelector(selector)?.textContent?.trim() ?? null;
    const stats = [...document.querySelectorAll(".proof-stats dd")].map((node) =>
      node.textContent?.trim()
    );
    const earned = Object.fromEntries(
      [...document.querySelectorAll(".proof-badge")].map((node) => [
        node.getAttribute("data-badge"),
        node.getAttribute("data-earned"),
      ])
    );
    const seal = document.querySelector("[data-seal-state]");
    return {
      streak: text('[data-testid="progress-streak"]'),
      level: text(".proof-level-number"),
      badges: earned,
      stats,
      sealState: seal?.getAttribute("data-seal-state") ?? null,
      sealRate: text('[data-testid="seal-rate"]'),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });

// L'inscription peut atterrir sur /app/onboarding : la console vit sur /app.
await page.goto(`${BASE}/app`, { waitUntil: "load" });
await page.waitForSelector(".proof-console", { timeout: 15_000 });
const empty = await readConsole();
check(empty.streak === "0", `compte neuf : série 0 (lu : ${empty.streak})`);
check(empty.level === "1", `compte neuf : niveau 1 (lu : ${empty.level})`);
check(
  Object.values(empty.badges).every((value) => value === "false"),
  "compte neuf : les huit badges sont verrouillés"
);
check(empty.overflow === 0, `compte neuf : aucun débordement horizontal (${empty.overflow}px)`);
check(
  empty.sealState === "dry" && empty.sealRate === "—",
  `compte neuf : sceau sec, aucun taux inventé (${empty.sealState} / ${empty.sealRate})`
);

// ── 2. cinq jours d'exécutions réelles ───────────────────────────────────────
const existingProject = db
  .prepare("SELECT id FROM projects WHERE workspace_id = ? AND deleted_at IS NULL LIMIT 1")
  .get(workspace.id)?.id;
const project = existingProject
  ? { project: { id: existingProject } }
  : await page.evaluate(async (workspaceId) => {
  const response = await fetch(`/api/v1/projects?workspaceId=${workspaceId}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      workspaceId,
      name: "Boutique Vasseur",
      baseUrl: "https://shop.example.com",
    }),
  });
  return response.json();
}, workspace.id);
const projectId = project?.project?.id;
check(Boolean(projectId), `projet créé (${projectId ?? project?.error?.code ?? "aucun"})`);

if (projectId) {
  const insert = db.prepare(
    `INSERT OR REPLACE INTO test_runs
       (id, workspace_id, project_id, status, started_at, ended_at, duration_ms, environment, revision, totals, created_at)
     VALUES (?, ?, ?, 'COMPLETED', ?, ?, 4200, 'local', NULL, ?, ?)`
  );
  for (let offset = 4; offset >= 0; offset -= 1) {
    const iso = new Date(Date.now() - offset * 86_400_000).toISOString();
    const totals = Object.fromEntries(
      modules.map((module) => [
        module,
        { total: 4, passed: 4, failed: 0, warnings: 0, errors: 0, skipped: 0 },
      ])
    );
    insert.run(
      `run_qa_${offset}_${Date.now()}`,
      workspace.id,
      projectId,
      iso,
      iso,
      JSON.stringify(totals),
      iso
    );
  }
  db.close();

  await page.goto(`${BASE}/app`, { waitUntil: "load" });
  await page.waitForSelector(".proof-console", { timeout: 15_000 });
  await page.waitForTimeout(1200);
  const seeded = await readConsole();
  check(seeded.streak === "5", `cinq jours : série 5 (lu : ${seeded.streak})`);
  check(seeded.stats[0] === "5", `cinq jours : 5 exécutions (lu : ${seeded.stats[0]})`);
  check(seeded.stats[1] === "120", `cinq jours : 120 cases réussies (lu : ${seeded.stats[1]})`);
  check(
    seeded.level === "1" && seeded.badges.first_scan === "true",
    "cinq jours : badge « premier relevé » obtenu"
  );
  check(
    seeded.badges.six_modules === "true" && seeded.badges.clean_sweep === "true",
    "cinq jours : badges « six yeux » et « sans faute » obtenus"
  );
  check(seeded.badges.streak_7 === "false", "cinq jours : la semaine reste à décrocher");
  check(seeded.overflow === 0, `cinq jours : aucun débordement (${seeded.overflow}px)`);
  check(
    seeded.sealState === "intact" && seeded.sealRate?.startsWith("100"),
    `cinq jours : sceau intact à 100 % (${seeded.sealState} / ${seeded.sealRate})`
  );

  await page.screenshot({ path: "/tmp/progress-1440.png", fullPage: false });
  const band = await page.$(".proof-console");
  if (band) await band.screenshot({ path: "/tmp/progress-band-1440.png" });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(800);
  const narrow = await readConsole();
  check(narrow.overflow === 0, `390 px : aucun débordement (${narrow.overflow}px)`);
  check(narrow.streak === "5", "390 px : la série reste lisible");
  if (band) await band.screenshot({ path: "/tmp/progress-band-390.png" });
  await page.screenshot({ path: "/tmp/progress-390.png", fullPage: false });

  // ── 3. cas extrêmes ────────────────────────────────────────────────────────
  await page.setViewportSize({ width: 1440, height: 900 });
  const worst = new DatabaseSync(DB_PATH);
  worst
    .prepare("UPDATE workspaces SET name = ? WHERE id = ?")
    .run("Atelier Vasseur, Carvalho & Fils, ingénierie logicielle", workspace.id);
  worst
    .prepare(
      "UPDATE test_runs SET totals = ? WHERE workspace_id = ?"
    )
    .run(
      JSON.stringify(
        Object.fromEntries(
          modules.map((module) => [
            module,
            { total: 166_666, passed: 166_665, failed: 1, warnings: 0, errors: 0, skipped: 0 },
          ])
        )
      ),
      workspace.id
    );
  const clone = worst.prepare(
    `INSERT OR REPLACE INTO test_runs
       (id, workspace_id, project_id, status, started_at, ended_at, duration_ms, environment, revision, totals, created_at)
     SELECT ?, workspace_id, project_id, 'COMPLETED', started_at, ended_at, duration_ms, environment, revision, totals, created_at
     FROM test_runs WHERE workspace_id = ? LIMIT 1`
  );
  for (let index = 0; index < 400; index += 1) {
    clone.run(`run_qa_extra_${index}_${Date.now()}`, workspace.id);
  }
  worst.close();

  await page.goto(`${BASE}/app`, { waitUntil: "load" });
  await page.waitForSelector(".proof-console", { timeout: 15_000 });
  await page.waitForTimeout(1200);
  const extreme = await readConsole();
  check(extreme.level === "7", `cas extrême : palier maximal (lu : ${extreme.level})`);
  check(extreme.overflow === 0, `cas extrême : aucun débordement (${extreme.overflow}px)`);
  check(
    extreme.badges.runs_50 === "true",
    "cas extrême : le badge des cinquante relevés s'ouvre"
  );
  const extremeBand = await page.$(".proof-console");
  if (extremeBand) await extremeBand.screenshot({ path: "/tmp/progress-band-extreme.png" });
}

console.log(
  consoleErrors.length ? `erreurs console :\n${consoleErrors.join("\n")}` : "erreurs console : aucune"
);
if (consoleErrors.length) failures.push("erreurs console");

await browser.close();
if (failures.length) {
  console.error(`\n${failures.length} échec(s):\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("\nconsole de progression : tout est vérifié");

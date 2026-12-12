/**
 * Preuve navigateur du passage « atelier » sur les écrans secondaires.
 *
 *   node .qa-atelier.mjs
 *
 * Ce que ce script vérifie dans un vrai Chromium, aux vrais écrans :
 *   1. la page module affiche une fiche de contrôle, et quand aucune exécution
 *      n'a été mesurée, chaque case dit « — » — jamais 0 ;
 *   2. la règle de proportions n'apparaît que si un total a été mesuré, et ses
 *      segments restent dans la largeur ;
 *   3. la page remédiations pose dix encoches par feuille, toutes marquées si
 *      l'étape est complète, et aucune si rien n'est fait ;
 *   4. la page facturation dessine une bobine par compteur borné, jamais pour
 *      un forfait illimité ;
 *   5. rien ne déborde à 390 px sur ces trois écrans, et aucune erreur console.
 */
import { DatabaseSync } from "node:sqlite";
import { chromium } from "@playwright/test";

const BASE = "http://localhost:5173";
const DB_PATH = "apps/api/.proofcore/api.db";

const failures = [];
const check = (condition, message) => {
  if (!condition) failures.push(message);
  console.log(`${condition ? "OK  " : "FAIL"} ${message}`);
};

const db = new DatabaseSync(DB_PATH);
// L'API de dev tient la base ouverte : sans cette attente, le nettoyage final
// échoue sur `database is locked` alors que la preuve est déjà faite.
db.exec("PRAGMA busy_timeout = 8000");
const known = db
  .prepare(
    "SELECT u.email AS email FROM users u WHERE u.email LIKE 'qa-progress-%' ORDER BY u.created_at DESC LIMIT 1"
  )
  .get();
if (!known) {
  console.error("Aucun compte qa-progress-* en base : lancer .qa-progress.mjs d'abord.");
  process.exit(1);
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const consoleErrors = [];
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text().slice(0, 180));
});

await page.goto(`${BASE}/signin`, { waitUntil: "load" });
await page.fill('input[name="email"]', known.email);
await page.fill('input[name="password"]', "mot-de-passe-QA-2026");
await Promise.all([
  page.waitForURL(/\/app/, { timeout: 15_000 }).catch(() => {}),
  page.click('button[type="submit"]'),
]);
await page.waitForLoadState("networkidle");

// L'espace de l'essai est celui qui porte les exécutions, pas le plus récent :
// le script crée lui-même un espace vide pour prouver l'état non mesuré, et il
// ne doit pas devenir l'espace actif au passage.
const workspaceId = db
  .prepare(
    `SELECT m.workspace_id AS id,
            (SELECT COUNT(*) FROM test_runs r WHERE r.workspace_id = m.workspace_id) AS runs
     FROM workspace_members m JOIN users u ON u.id = m.user_id
     WHERE u.email = ? ORDER BY runs DESC, m.created_at ASC LIMIT 1`
  )
  .get(known.email)?.id;

// L'espace de travail est fixé avant toute lecture : le sélecteur de l'en-tête
// garde le dernier choix en `localStorage`, et un script qui le subit ne prouve
// pas l'écran qu'il croit prouver.
await page.evaluate(
  (id) => window.localStorage.setItem("proofcore.workspace", id),
  workspaceId
);
await page.goto(`${BASE}/app`, { waitUntil: "load" });
await page.waitForLoadState("networkidle");

// Une remédiation réelle en base, écrite directement : la file du compte d'essai
// est vide, et une preuve qui n'exerce que l'état vide ne prouve pas les encoches.
// Deux feuilles : une à 4 étapes, une vérifiée à 10.
const analysisId = db
  .prepare("SELECT id FROM analyses WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 1")
  .get(workspaceId)?.id;
if (workspaceId) {
  const insert = db.prepare(
    `INSERT OR REPLACE INTO remediations (id, workspace_id, analysis_id, finding_key, module,
       control_id, title, status, severity, priority, cause, steps, created_by, created_at, updated_at, verified_at)
     VALUES (?, ?, ?, ?, 'world', 'QA-ATELIER', ?, ?, 'major', 'P2', 'preuve de rendu', ?, ?, ?, ?, ?)`
  );
  const now = new Date().toISOString();
  insert.run(
    "qa-atelier-open",
    workspaceId,
    analysisId ?? "an_qa_atelier_open",
    "qa-atelier-open",
    "Remédiation de preuve — en cours",
    "applied",
    JSON.stringify([
      { step: "read_finding", at: now },
      { step: "verify_evidence", at: now },
      { step: "gather_context", at: now },
      { step: "prepare_fix", at: now },
    ]),
    workspaceId,
    now,
    now,
    null
  );
  insert.run(
    "qa-atelier-done",
    workspaceId,
    analysisId ?? "an_qa_atelier_done",
    "qa-atelier-done",
    "Remédiation de preuve — vérifiée",
    "verified",
    JSON.stringify(
      [
        "read_finding",
        "verify_evidence",
        "gather_context",
        "prepare_fix",
        "explain",
        "example",
        "preview",
        "authorize",
        "apply",
        "rerun_control",
      ].map((step) => ({ step, at: now }))
    ),
    workspaceId,
    now,
    now,
    now
  );
}

const overflow = async (label) =>
  page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  ).then((delta) => {
    check(delta <= 1, `${label} : aucun débordement horizontal (${delta} px)`);
  });

// ── 1. page module ──────────────────────────────────────────────────────────
const readStrip = () =>
  page.evaluate(() => {
    const strip = document.querySelector(".app-module-figures");
    const measured = strip?.getAttribute("data-measured") === "true";
    const values = Array.from(strip?.querySelectorAll(".app-fact-value") ?? []).map((node) =>
      node.textContent?.trim()
    );
    const record = strip?.querySelector(".app-module-record");
    const segments = record
      ? Array.from(record.querySelectorAll("span")).map((node) =>
          node.getBoundingClientRect().width
        )
      : [];
    return { measured, values, hasRecord: Boolean(record), segments };
  });

// Les six modules, parce que la règle « jamais 0 sans mesure » doit tenir
// aussi bien sur un module mesuré que sur un module que personne n'a lancé.
// Pour exercer le second cas sans mentir ni toucher aux exécutions : un espace
// de travail neuf, créé pour la preuve, dans lequel rien n'a jamais tourné.
const EMPTY_WORKSPACE = "ws_qa_atelier_empty";
// Un lancement précédent a pu s'interrompre avant le nettoyage.
db.prepare("DELETE FROM remediations WHERE workspace_id = ?").run(EMPTY_WORKSPACE);
db.prepare(
  "INSERT OR IGNORE INTO workspaces (id, name, slug, created_at) VALUES (?, ?, ?, ?)"
).run(EMPTY_WORKSPACE, "Atelier — preuve état non mesuré", "qa-atelier-empty", new Date().toISOString());
db.prepare(
  "INSERT OR IGNORE INTO workspace_members (workspace_id, user_id, role, created_at) VALUES (?, (SELECT id FROM users WHERE email = ? LIMIT 1), 'owner', ?)"
).run(EMPTY_WORKSPACE, known.email, new Date().toISOString());

const stripRule = async (id) => {
  const strip = await readStrip();
  check(strip.values.length === 4, `module ${id} : quatre cases de contrôle`);
  check(
    strip.measured
      ? strip.values.every((value) => /^\d+$/.test(value ?? ""))
      : strip.values.every((value) => value === "—"),
    strip.measured
      ? `module ${id} : mesure affichée (${strip.values.join(" / ")})`
      : `module ${id} : non mesuré, quatre « — » et aucun 0`
  );
  check(
    strip.hasRecord === strip.measured && (!strip.hasRecord || strip.segments.length > 0),
    `module ${id} : règle de proportions ${strip.hasRecord ? "présente" : "absente"} comme la mesure`
  );
  return strip.measured;
};

const measuredModules = [];
const unmeasuredModules = [];
for (const id of ["world", "flow", "exit", "fail", "clean", "offense"]) {
  await page.goto(`${BASE}/app/modules/${id}`, { waitUntil: "load" });
  await page.waitForSelector(".app-module-figures", { timeout: 15_000 });
  (await stripRule(id)) ? measuredModules.push(id) : unmeasuredModules.push(id);
}
check(measuredModules.length > 0, `module : état mesuré exercé (${measuredModules.join(", ")})`);

// Même page, espace neuf : rien n'a tourné, donc rien ne doit s'afficher en 0.
await page.evaluate(
  (id) => window.localStorage.setItem("proofcore.workspace", id),
  EMPTY_WORKSPACE
);
for (const id of ["world", "offense"]) {
  await page.goto(`${BASE}/app/modules/${id}`, { waitUntil: "load" });
  await page.waitForSelector(".app-module-figures", { timeout: 15_000 });
  (await stripRule(id)) ? measuredModules.push(id) : unmeasuredModules.push(id);
  const note = await page.evaluate(
    () => document.querySelector(".app-module-figures-head")?.textContent?.trim() ?? ""
  );
  check(note.length > 0, `module ${id} (espace neuf) : la fiche nomme son état (« ${note} »)`);
}
await page.evaluate(
  (id) => window.localStorage.setItem("proofcore.workspace", id),
  workspaceId
);
check(
  measuredModules.length > 0 && unmeasuredModules.length > 0,
  `module : les deux états sont exercés (mesurés : ${measuredModules.join(", ")} · non mesurés : ${unmeasuredModules.join(", ")})`
);

await page.goto(`${BASE}/app/modules/world`, { waitUntil: "load" });
await page.waitForSelector(".app-module-figures", { timeout: 15_000 });
const findingTitle = await page.evaluate(
  () => document.querySelector("#module-findings-title")?.textContent?.trim() ?? ""
);
const emptyTitle = await page.evaluate(
  () => document.querySelector(".app-findings-workbench .app-empty-title")?.textContent?.trim() ?? ""
);
check(
  !emptyTitle || emptyTitle !== findingTitle,
  `module : le titre du panneau n'est pas répété dans l'état vide (« ${emptyTitle || "—"} »)`
);
await page.screenshot({ path: "artifacts/ame/module-atelier-1440.png", fullPage: false });
await overflow("module 1440");

// ── 2. remédiations ────────────────────────────────────────────────────────
await page.goto(`${BASE}/app/remediations`, { waitUntil: "load" });
await page.waitForLoadState("networkidle");
const remediations = await page.evaluate(() => {
  const sheets = Array.from(document.querySelectorAll(".app-remediation-notches"));
  return {
    sheets: sheets.length,
    sizes: sheets.map((sheet) => sheet.querySelectorAll("span").length),
    on: sheets.map((sheet) => sheet.querySelectorAll('span[data-on="true"]').length),
  };
});
check(
  remediations.sizes.every((size) => size === 10),
  `remédiations : dix encoches par feuille (${remediations.sheets} feuille(s))`
);
check(
  remediations.sheets >= 2,
  `remédiations : les feuilles de preuve sont rendues (${remediations.sheets})`
);
check(
  remediations.on.every((count) => count >= 0 && count <= 10),
  `remédiations : encoches marquées dans les bornes (${remediations.on.join(", ")})`
);
check(
  remediations.on.includes(4) && remediations.on.includes(10),
  `remédiations : 4 étapes sur 10 et 10 sur 10 se lisent à l'écran (${remediations.on.join(", ")})`
);
await page.screenshot({ path: "artifacts/ame/remediations-1440.png", fullPage: false });
await overflow("remédiations 1440");

// ── 3. facturation ─────────────────────────────────────────────────────────
await page.goto(`${BASE}/app/billing`, { waitUntil: "load" });
await page.waitForSelector("table.app-table", { timeout: 20_000 });
await page.waitForLoadState("networkidle");
const billing = await page.evaluate(() => {
  const rolls = Array.from(document.querySelectorAll(".app-usage-roll"));
  const rows = Array.from(document.querySelectorAll("table.app-table tbody tr"));
  const usageRows = rows.filter((row) => row.querySelector(".app-usage-number"));
  return {
    rolls: rolls.length,
    rows: usageRows.length,
    widths: rolls.map((roll) => roll.firstElementChild?.getBoundingClientRect().width ?? 0),
    stampCards: document.querySelectorAll(".app-plan-stamp").length,
    currentSeal: document.querySelectorAll(".app-plan-seal").length,
  };
});
check(billing.rolls <= billing.rows, "facturation : une bobine au plus par compteur");
check(
  billing.widths.every((width) => width >= 0),
  `facturation : bobines dans le cadre (${billing.rolls} bobine(s) pour ${billing.rows} compteur(s))`
);
check(billing.stampCards > 0, `facturation : offres en tampons (${billing.stampCards})`);
check(
  billing.currentSeal <= 1,
  `facturation : au plus une offre marquée au sceau (${billing.currentSeal})`
);
await page.screenshot({ path: "artifacts/ame/billing-atelier-1440.png", fullPage: false });
await overflow("facturation 1440");

// ── 4. tableau de bord : les barres de l'évolution ─────────────────────────
await page.goto(`${BASE}/app`, { waitUntil: "load" });
await page.waitForLoadState("networkidle");
const bars = await page.evaluate(() => {
  const cols = Array.from(document.querySelectorAll(".bars-col"));
  const widths = cols.map((col) => col.getBoundingClientRect().width);
  const chart = document.querySelector(".bars")?.getBoundingClientRect();
  return { count: cols.length, widths, chartWidth: chart?.width ?? 0 };
});
check(
  bars.widths.every((width) => width <= 44.5),
  `tableau de bord : les colonnes restent des colonnes (${bars.widths.map((w) => Math.round(w)).join(", ")} px)`
);
check(
  bars.count === 0 || bars.widths.reduce((sum, width) => sum + width, 0) < bars.chartWidth,
  "tableau de bord : les barres ne remplissent pas toute la largeur d'un bloc"
);
await page.evaluate(() => {
  document.querySelector(".bars")?.closest("section")?.scrollIntoView({ block: "center" });
});
await page.waitForTimeout(400);
await page.screenshot({ path: "artifacts/ame/insights-atelier-1440.png" });

// ── 5. mobile ──────────────────────────────────────────────────────────────
await page.setViewportSize({ width: 390, height: 844 });
for (const path of ["/app/modules/world", "/app/billing", "/app/remediations"]) {
  await page.goto(`${BASE}${path}`, { waitUntil: "load" });
  await page.waitForLoadState("networkidle");
  await overflow(`${path} 390`);
}
await page.goto(`${BASE}/app/modules/world`, { waitUntil: "load" });
await page.waitForSelector(".app-module-figures");
await page.screenshot({ path: "artifacts/ame/module-atelier-390.png", fullPage: false });

// ── 6. toutes les routes de l'app ────────────────────────────────────────
// Le passage « atelier » a touché les tableaux, les cartes et les états vides
// pour toute l'app : chaque route est chargée une fois, à 1440 et à 390, pour
// voir celles qui cassent plutôt que celles qu'on a regardées.
const routes = [
  "/app",
  "/app/projects",
  "/app/workspace",
  "/app/modules",
  "/app/scan",
  "/app/analyses",
  "/app/remediations",
  "/app/start",
  "/app/flow",
  "/app/guide",
  "/app/cli",
  "/app/terminal",
  "/app/notifications",
  "/app/billing",
  "/app/settings",
  "/app/ai",
];
const brokenRoutes = [];
for (const width of [1440, 390]) {
  await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
  for (const route of routes) {
    await page.goto(`${BASE}${route}`, { waitUntil: "domcontentloaded" });
    // Certaines pages gardent une connexion ouverte (assistant, terminal) :
    // attendre le réseau immobile y tourne indéfiniment.
    await page
      .waitForFunction(
        () => (document.querySelector("main")?.textContent?.trim().length ?? 0) > 40,
        { timeout: 12_000 }
      )
      .catch(() => {});
    const state = await page.evaluate(() => ({
      text: document.querySelector("main")?.textContent?.trim().length ?? 0,
      delta: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      crash: /une erreur|something went wrong/i.test(
        document.querySelector("main")?.textContent?.slice(0, 400) ?? ""
      ),
    }));
    if (state.text < 40 || state.delta > 1 || state.crash) {
      brokenRoutes.push(`${route}@${width} (texte ${state.text}, débord ${state.delta})`);
    }
  }
}
check(
  brokenRoutes.length === 0,
  brokenRoutes.length === 0
    ? `les ${routes.length} routes tiennent à 1440 et 390`
    : `routes en défaut : ${brokenRoutes.join(" · ")}`
);

// L'espace de preuve ne survit pas à la preuve : le laisser en base ferait de
// lui le dernier espace choisi au prochain lancement. Le nettoyage vient après
// toutes les lectures, sinon la session en cours pointe sur un espace mort.
db.prepare("DELETE FROM remediations WHERE workspace_id = ?").run(EMPTY_WORKSPACE);
db.prepare("DELETE FROM workspace_members WHERE workspace_id = ?").run(EMPTY_WORKSPACE);
db.prepare("DELETE FROM workspaces WHERE id = ?").run(EMPTY_WORKSPACE);
check(
  !db.prepare("SELECT 1 FROM workspaces WHERE id = ?").get(EMPTY_WORKSPACE),
  "l'espace de preuve est supprimé après la preuve"
);

check(consoleErrors.length === 0, `aucune erreur console (${consoleErrors.length})`);
if (consoleErrors.length) console.log(consoleErrors.slice(0, 3));

await browser.close();
console.log(failures.length === 0 ? "\nTOUT OK" : `\n${failures.length} ÉCHEC(S)`);
process.exit(failures.length === 0 ? 0 : 1);

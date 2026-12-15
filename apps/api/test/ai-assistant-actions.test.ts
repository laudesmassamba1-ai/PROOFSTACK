import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { ScanFinding, ScanResult } from "@proofcore/core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { recordScanAnalysis } from "../src/routes/analyses.js";
import { recordScanExecution } from "../src/scan-execution.js";
import { bootstrap, type Harness } from "./harness.js";

/**
 * The assistant as the product's thread: it reads the last report and its gestures, orders
 * the corrections, and proposes actions a person confirms.
 *
 * The model is a scripted local server: these tests prove what the server gives a model and
 * refuses to it, not how a real model uses it.
 */

type Json = Record<string, unknown>;
type Answer = { tool?: { name: string; args: Json }; text?: string };

let script: Answer[] = [];
let received: { messages: { role: string; content: unknown }[] }[] = [];
let upstream = "";
let close: () => void = () => undefined;

beforeAll(async () => {
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk: Buffer) => {
      raw += String(chunk);
    });
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      if (req.method === "GET") {
        res.end(JSON.stringify({ data: [{ id: "test-model" }] }));
        return;
      }
      received.push(JSON.parse(raw));
      const next = script.shift() ?? { text: "Réponse finale." };
      res.end(
        JSON.stringify({
          choices: [
            {
              message: next.tool
                ? {
                    role: "assistant",
                    content: null,
                    tool_calls: [
                      {
                        id: "call_1",
                        type: "function",
                        function: {
                          name: next.tool.name,
                          arguments: JSON.stringify(next.tool.args),
                        },
                      },
                    ],
                  }
                : { role: "assistant", content: next.text },
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        })
      );
    });
  });
  upstream = await new Promise<string>((resolve) => {
    server.listen(0, "127.0.0.1", () =>
      resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`)
    );
  });
  close = () => server.close();
});
afterAll(() => close());

let harness: Harness;
beforeEach(async () => {
  harness = await bootstrap({
    AI_KEYS_SECRET: "0123456789abcdef0123456789abcdef",
    MANAGED_AI_PROVIDER: "openai",
    MANAGED_AI_BASE_URL: upstream,
    MANAGED_AI_MODEL: "test-model",
    MANAGED_AI_API_KEY: "sk-managed-secret",
  });
  script = [];
  received = [];
});

type Account = Awaited<ReturnType<Harness["signUp"]>>;

async function subscribe(account: Account): Promise<void> {
  const now = new Date();
  const id = account.workspaceId;
  await harness.services.billing.saveCustomer({
    id: `cus_${id}`,
    email: `${id}@example.com`,
    emailNormalized: `${id}@example.com`,
    name: "Tester",
    country: null,
    createdAt: now.toISOString(),
  });
  await harness.services.billing.saveSubscription({
    id: `sub_${id}`,
    workspaceId: id,
    customerId: `cus_${id}`,
    planKey: "developer",
    currency: "USD",
    period: "monthly",
    state: "ACTIVE",
    currentPeriodStart: now.toISOString(),
    currentPeriodEnd: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
    cancelAtPeriodEnd: false,
    trialEndsAt: null,
    provider: "sandbox",
    pendingPlanKey: null,
    fundedByIntentIds: [],
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  });
}

const FINDINGS: ScanFinding[] = [
  { module: "fail", id: "hsts", status: "FAIL", observed: "HSTS header absent", why: "w" },
  { module: "fail", id: "csp", status: "WARN", observed: "CSP header absent", why: "w" },
  { module: "clean", id: "headings", status: "PASS", observed: "one h1", why: "w" },
  { module: "world", id: "html_lang", status: "FAIL", observed: "SECRET-LANG-RESULT", why: "w" },
  { module: "world", id: "viewport", status: "SKIPPED", observed: "not read", why: "w" },
];

const ONE_HIDDEN_DEFECT: ScanFinding[] = [
  { module: "fail", id: "hsts", status: "PASS", observed: "present", why: "w" },
  { module: "world", id: "html_lang", status: "FAIL", observed: "SECRET-LANG-RESULT", why: "w" },
];

/** Store one scan exactly as the product stores it: report, execution, analysis. */
async function storeScan(
  account: Account,
  options: { id: string; free?: boolean; findings?: ScanFinding[]; at?: string }
): Promise<string> {
  const url = "https://shop.example/";
  const at = options.at ?? new Date().toISOString();
  const result = {
    url,
    finalUrl: url,
    status: 200,
    contentType: "text/html",
    bytes: 10,
    durationMs: 12,
    scannedAt: at,
    findings: options.findings ?? FINDINGS,
    modules: [
      { module: "fail", passed: 0, warnings: 1, failed: 1, skipped: 0, score: 41, verdict: "fail" },
    ],
    probes: [],
    clientRendered: false,
    ownership: "unverified",
    redacted: true,
    login: null,
    verification: { tokenProvided: false, found: false, where: null },
    visit: {
      ran: true,
      plannedBy: "rules",
      durationMs: 900,
      steps: [
        {
          id: "menu",
          module: "clean",
          status: "done",
          label: { fr: "Ouverture du menu", en: "Opening the menu" },
          detail: { fr: "Le menu s'ouvre", en: "SECRET-GESTURE-RESULT" },
        },
      ],
    },
  } as unknown as ScanResult;
  const free = options.free === true;
  await harness.services.store.createPageAudit({
    id: options.id,
    workspaceId: account.workspaceId,
    createdBy: account.userId,
    url,
    finalUrl: url,
    status: 200,
    durationMs: 12,
    worstVerdict: "fail",
    failed: 2,
    warnings: 1,
    payload: JSON.stringify(result),
    ownership: "unverified",
    redacted: true,
    projectId: null,
    freePreview: free,
  });
  const execution = await recordScanExecution(harness.services, {
    auditId: options.id,
    workspaceId: account.workspaceId,
    projectId: null,
    url,
    startedAt: at,
    endedAt: at,
    result,
    freePreview: free,
  });
  return recordScanAnalysis(harness.services, {
    auditId: options.id,
    workspaceId: account.workspaceId,
    projectId: null,
    createdBy: account.userId,
    url,
    source: "WEB",
    startedAt: at,
    endedAt: at,
    modules: result.findings.map((item) => item.module),
    runId: execution.runId,
    environment: "production",
    result: {},
    freePreview: free,
  });
}

interface ChatBody {
  message: string;
  trace: { tool: string; summary: string; actions?: Json[] }[];
}

function ask(account: Account, extra: Json = {}, headers: Record<string, string> = {}) {
  return harness.request("/api/v1/ai/chat", {
    method: "POST",
    cookie: account.cookie,
    headers,
    body: JSON.stringify({
      workspaceId: account.workspaceId,
      message: "Question",
      effort: "balanced",
      ...extra,
    }),
  });
}

/** One turn where the model calls one tool, and what that tool answered to the model. */
async function callTool(account: Account, name: string, args: Json = {}, workspaceId?: string) {
  script = [{ tool: { name, args } }, { text: "Voici." }];
  received = [];
  const response = await ask(account, workspaceId ? { workspaceId } : {});
  expect(response.status, await response.clone().text()).toBe(200);
  const body = (await response.json()) as ChatBody;
  const result = received[1]?.messages.find((message) => message.role === "tool");
  return { step: body.trace[0], told: String(result?.content ?? "") };
}

describe("latest_report", () => {
  it("gives the last scan with the gestures of its visit", async () => {
    const ada = await harness.signUp("report@example.com");
    await subscribe(ada);
    const analysisId = await storeScan(ada, { id: "aud_paid" });
    const { step, told } = await callTool(ada, "latest_report");
    expect(told).toContain("HSTS header absent");
    expect(told).toContain("Opening the menu");
    expect(told).toContain("SECRET-GESTURE-RESULT");
    expect(told).toContain(analysisId);
    expect(step?.actions).toEqual([
      { kind: "report", auditId: "aud_paid", url: "https://shop.example/" },
    ]);
  });

  it("says there is no report instead of leaving the model to guess", async () => {
    const ada = await harness.signUp("empty@example.com");
    const { told, step } = await callTool(ada, "latest_report");
    expect(told).toContain("no_report");
    expect(step?.summary).toBe("aucun rapport");
  });
});

describe("the free offer", () => {
  it("gives the model only the results the free report shows", async () => {
    const ada = await harness.signUp("free-mask@example.com");
    const analysisId = await storeScan(ada, { id: "aud_free", free: true });
    const { told: report } = await callTool(ada, "latest_report");
    // The test is named, its result is not; the gesture is named, its result is not.
    expect(report).toContain("world:html_lang");
    expect(report).not.toContain("SECRET-LANG-RESULT");
    expect(report).not.toContain("SECRET-GESTURE-RESULT");
    expect(report).not.toContain('"score"');

    const { told: order } = await callTool(ada, "correction_order", { analysisId });
    expect(order).not.toContain("SECRET-LANG-RESULT");
  });

  it("applies the same rule to every tool that reads an execution or an analysis", async () => {
    const ada = await harness.signUp("free-mask-old@example.com");
    const analysisId = await storeScan(ada, { id: "aud_free", free: true });
    const { told: findings } = await callTool(ada, "analysis_findings", { analysisId });
    expect(findings).toContain("HSTS header absent");
    expect(findings).not.toContain("SECRET-LANG-RESULT");

    const { told: run } = await callTool(ada, "get_report", { runId: "aud_free" });
    expect(run).toContain("HSTS header absent");
    expect(run).not.toContain("SECRET-LANG-RESULT");

    const { told: analyzed } = await callTool(ada, "analyze_run", { runId: "aud_free" });
    expect(analyzed).not.toContain("SECRET-LANG-RESULT");
  });

  it("counts and concludes on the shown results only", async () => {
    const ada = await harness.signUp("free-totals@example.com");
    // One visible pass; the only defect belongs to the results the report does not show.
    const project = await harness.services.store.createProject({
      workspaceId: ada.workspaceId,
      name: "shop",
      baseUrl: "https://shop.example",
      stack: "web",
      environment: "production",
      enabledModules: ["fail", "world"],
    });
    await storeScan(ada, { id: "aud_free", free: true, findings: ONE_HIDDEN_DEFECT });
    for (const [name, args] of [
      ["recent_runs", {}],
      ["workspace_overview", {}],
      ["module_status", { projectId: project.id }],
      ["get_report", { runId: "aud_free" }],
      ["analyze_run", { runId: "aud_free" }],
    ] as [string, Json][]) {
      const { told } = await callTool(ada, name, args);
      expect(told, name).toContain("aud_free");
      expect(told, name).not.toMatch(/"failed":\s*[1-9]/);
      expect(told, name).not.toContain('"FAILED"');
    }
  });

  it("keeps the complete counts of a subscriber's scan", async () => {
    const ada = await harness.signUp("paid-totals@example.com");
    await subscribe(ada);
    await storeScan(ada, { id: "aud_paid", findings: ONE_HIDDEN_DEFECT });
    const { told } = await callTool(ada, "recent_runs");
    expect(told).toMatch(/"failed":\s*1/);
    expect(told).toContain('"FAILED"');
  });

  it("refuses to detail, follow, fix or verify a result the report does not show", async () => {
    const ada = await harness.signUp("free-finding@example.com");
    const complete = await storeScan(ada, { id: "aud_complete" });
    const free = await storeScan(ada, { id: "aud_free", free: true });
    const { told } = await callTool(ada, "analysis_findings", { analysisId: complete });
    const key = /"key":\s*"([^"]*html_lang[^"]*)"/.exec(told)?.[1] ?? "";
    expect(key).not.toBe("");
    const opened = await harness.request("/api/v1/remediations", {
      method: "POST",
      cookie: ada.cookie,
      body: JSON.stringify({ workspaceId: ada.workspaceId, analysisId: complete, findingKey: key }),
    });
    expect(opened.status, await opened.clone().text()).toBe(201);
    const remediationId = ((await opened.json()) as { remediation: { id: string } }).remediation.id;

    for (const [name, args] of [
      ["finding_details", { analysisId: free, findingKey: key }],
      ["open_remediation", { analysisId: free, findingKey: key, confirm: true }],
      ["prepare_code_patch", { analysisId: free, findingKey: key, repository: "a/b", ref: "main" }],
      ["generate_remediation", { analysisId: free, findingKey: key }],
      ["verify_remediation", { remediationId, analysisId: free, confirm: true }],
    ] as [string, Json][]) {
      const { told: answer, step } = await callTool(ada, name, args);
      expect(answer, name).toContain("withheld_by_free_offer");
      expect(answer, name).not.toContain("SECRET-LANG-RESULT");
      expect(step?.actions, name).toBeUndefined();
    }
    const untouched = await harness.services.store.getRemediation(ada.workspaceId, remediationId);
    expect(untouched?.verificationOutcome ?? null).toBeNull();
  });

  it("lists, compares and gives as screen context the shown results only", async () => {
    const ada = await harness.signUp("free-lists@example.com");
    const first = await storeScan(ada, { id: "aud_first", free: true });
    const second = await storeScan(ada, { id: "aud_second", free: true });
    for (const [name, args] of [
      ["recent_findings", { limit: 20 }],
      ["workspace_overview", {}],
      ["compare_analyses", { base: first, target: second }],
      ["analysis_details", { analysisId: second }],
      ["list_analyses", {}],
    ] as [string, Json][]) {
      const { told } = await callTool(ada, name, args);
      expect(told, name).not.toContain("SECRET-LANG-RESULT");
      expect(told, name).not.toContain("WORLD · html_lang");
    }
    received = [];
    const response = await ask(ada, { context: { kind: "report", auditId: "aud_second" } });
    expect(response.status).toBe(200);
    const sent = JSON.stringify(received);
    expect(sent).toContain("HSTS header absent");
    expect(sent).not.toContain("SECRET-LANG-RESULT");
  });

  it("does not run a complete live audit without a subscription", async () => {
    const ada = await harness.signUp("free-live@example.com");
    for (const name of ["site_audit", "fail_scan", "clean_audit"]) {
      const { told } = await callTool(ada, name, { url: "https://shop.example/" });
      expect(told, name).toContain("plan_required");
    }
  });
});

describe("correction_order", () => {
  it("orders the open points by exposure and offers a follow-up the route accepts", async () => {
    const ada = await harness.signUp("order@example.com");
    await subscribe(ada);
    const analysisId = await storeScan(ada, { id: "aud_order" });
    const { step, told } = await callTool(ada, "correction_order");
    const order = JSON.parse(told.slice(told.indexOf("{"))) as {
      order: { status: string; rank: number }[];
    };
    expect(order.order.length).toBe(3);
    expect(order.order.every((item) => item.status !== "PASSED")).toBe(true);
    const action = step?.actions?.[0] as Json;
    expect(action).toMatchObject({ kind: "remediation", analysisId });

    // Nothing was opened by the model: the click does it, through the product's route.
    const before = await harness.services.store.listRemediations(ada.workspaceId, {
      limit: 10,
      offset: 0,
    });
    expect(before.total).toBe(0);
    const opened = await harness.request("/api/v1/remediations", {
      method: "POST",
      cookie: ada.cookie,
      body: JSON.stringify({
        workspaceId: ada.workspaceId,
        analysisId: action.analysisId,
        findingKey: action.findingKey,
      }),
    });
    expect(opened.status, await opened.clone().text()).toBe(201);
  });
});

describe("propose_scan", () => {
  it("prepares a scan for one module and launches nothing", async () => {
    const ada = await harness.signUp("propose@example.com");
    const { step, told } = await callTool(ada, "propose_scan", {
      url: "https://shop.example/",
      modules: ["fail"],
    });
    expect(told).toContain('"launched":false');
    expect(step?.actions).toEqual([
      {
        kind: "scan",
        url: "https://shop.example/",
        modules: ["fail"],
        projectId: null,
        quota: { free: true, remaining: 2, limit: 2 },
      },
    ]);
    const audits = await harness.services.store.listPageAudits(ada.workspaceId, {
      limit: 5,
      offset: 0,
    });
    expect(audits.total).toBe(0);
    expect(await harness.services.store.countFreePreviews(ada.userId)).toBe(0);
  });

  it("offers no button when the free analyses are used, and refuses a private address", async () => {
    const ada = await harness.signUp("spent@example.com");
    await storeScan(ada, { id: "aud_one", free: true });
    await storeScan(ada, { id: "aud_two", free: true });
    const spent = await callTool(ada, "propose_scan", { url: "https://shop.example/" });
    expect(spent.told).toContain("free_analysis_used");
    expect(spent.step?.actions).toBeUndefined();

    const bob = await harness.signUp("private@example.com");
    const refused = await callTool(bob, "propose_scan", { url: "http://169.254.169.254/" });
    expect(refused.told).toContain("url_not_scannable");
    expect(refused.step?.actions).toBeUndefined();
  });
});

describe("compare_analyses", () => {
  it("compares the last two scans of the same address without being given ids", async () => {
    const ada = await harness.signUp("compare@example.com");
    await subscribe(ada);
    await storeScan(ada, { id: "aud_before" });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await storeScan(ada, {
      id: "aud_after",
      findings: FINDINGS.map((item) =>
        item.id === "hsts" ? { ...item, status: "PASS", observed: "present" } : item
      ),
    });
    const { step } = await callTool(ada, "compare_analyses");
    expect(step?.summary).toContain("1 corrigé(s)");
  });
});

describe("authorisation", () => {
  it("keeps one account's reports, findings and follow-ups out of another's", async () => {
    const ada = await harness.signUp("tenant-a@example.com");
    const bob = await harness.signUp("tenant-b@example.com");
    // A subscription, so that a quota is never what stops the question.
    await subscribe(bob);
    const analysisId = await storeScan(ada, { id: "aud_ada" });
    const projectId = (await harness.services.store.listProjects(ada.workspaceId))[0]?.id ?? "";
    const { step: ordered } = await callTool(ada, "correction_order", { analysisId });
    const findingKey = String(ordered?.actions?.[0]?.findingKey);
    const opened = await harness.request("/api/v1/remediations", {
      method: "POST",
      cookie: ada.cookie,
      body: JSON.stringify({ workspaceId: ada.workspaceId, analysisId, findingKey }),
    });
    const remediationId = ((await opened.json()) as { remediation: { id: string } }).remediation.id;

    for (const [name, args] of [
      ["latest_report", {}],
      ["latest_report", { auditId: "aud_ada" }],
      ["latest_report", { analysisId }],
      ["correction_order", { analysisId }],
      ["compare_analyses", { base: analysisId, target: analysisId }],
      ["open_remediation", { analysisId, findingKey, confirm: true }],
      ["get_report", { runId: "aud_ada" }],
      ["analyze_run", { runId: "aud_ada" }],
      ["recent_runs", {}],
      ["recent_findings", {}],
      ["workspace_overview", {}],
      ["module_status", { projectId }],
      ["list_projects", {}],
      ["list_analyses", {}],
      ["list_remediations", {}],
      ["analysis_details", { analysisId }],
      ["analysis_findings", { analysisId }],
      ["finding_details", { analysisId, findingKey }],
      ["generate_remediation", { analysisId, findingKey }],
      ["prepare_code_patch", { analysisId, findingKey, repository: "a/b", ref: "main" }],
      ["verify_remediation", { remediationId, analysisId, confirm: true }],
      ["propose_scan", { url: "https://other.example/", projectId }],
    ] as [string, Json][]) {
      const { told, step } = await callTool(bob, name, args);
      expect(told, name).not.toContain("shop.example");
      expect(told, name).not.toContain("HSTS header absent");
      expect(step?.actions, name).toBeUndefined();
    }
    const kept = await harness.services.store.getRemediation(ada.workspaceId, remediationId);
    expect(kept?.verificationOutcome ?? null).toBeNull();
    // Another workspace's id in the request is refused before any model call.
    received = [];
    const foreign = await ask(bob, { workspaceId: ada.workspaceId });
    expect(foreign.status).toBe(404);
    // So is another workspace's report as the open screen.
    const context = await ask(bob, { context: { kind: "report", auditId: "aud_ada" } });
    expect(context.status).toBe(404);
    expect(received).toHaveLength(0);
  });

  it("gives a viewer no tool that writes or spends", async () => {
    const ada = await harness.signUp("role-owner@example.com");
    const eve = await harness.signUp("role-viewer@example.com");
    const analysisId = await storeScan(ada, { id: "aud_role" });
    await harness.services.store.addWorkspaceMember({
      workspaceId: ada.workspaceId,
      userId: eve.userId,
      role: "viewer",
    });

    const read = await callTool(eve, "latest_report", {}, ada.workspaceId);
    expect(read.told).toContain("HSTS header absent");
    for (const [name, args] of [
      ["open_remediation", { analysisId, findingKey: "x", confirm: true }],
      ["propose_scan", { url: "https://shop.example/" }],
      ["module_run", { projectId: "p", module: "fail", confirm: true }],
    ] as [string, Json][]) {
      const { told, step } = await callTool(eve, name, args, ada.workspaceId);
      expect(told, name).toContain("insufficient_role");
      expect(step?.actions, name).toBeUndefined();
    }
    // The order is readable; the buttons that would be refused are not drawn.
    const order = await callTool(eve, "correction_order", {}, ada.workspaceId);
    expect(order.told).toContain("rank");
    expect(order.step?.actions).toBeUndefined();
  });
});

describe("open_remediation", () => {
  it("offers a button when the person has not confirmed", async () => {
    const ada = await harness.signUp("confirm@example.com");
    const analysisId = await storeScan(ada, { id: "aud_confirm", free: true });
    const { step: ordered } = await callTool(ada, "correction_order", { analysisId });
    const findingKey = String(ordered?.actions?.[0]?.findingKey);
    const { step } = await callTool(ada, "open_remediation", { analysisId, findingKey });
    expect(step?.actions?.[0]).toMatchObject({ kind: "remediation", analysisId, findingKey });
    const { total } = await harness.services.store.listRemediations(ada.workspaceId, {
      limit: 5,
      offset: 0,
    });
    expect(total).toBe(0);
  });
});

describe("the live turn", () => {
  const events = async (response: Response) =>
    (await response.text())
      .split("\n\n")
      .map((chunk) => chunk.split("\n").find((line) => line.startsWith("data:")))
      .filter((line): line is string => Boolean(line))
      .map((line) => JSON.parse(line.slice(5)) as Json);

  it("streams each tool as it starts and ends, then the same answer as the plain route", async () => {
    const ada = await harness.signUp("stream@example.com");
    await storeScan(ada, { id: "aud_stream", free: true });
    script = [{ tool: { name: "latest_report", args: {} } }, { text: "Voici." }];
    const response = await ask(ada, {}, { accept: "text/event-stream" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const list = await events(response);
    const tools = list.filter((event) => event.type === "tool");
    expect(tools.map((event) => [event.tool, event.status])).toEqual([
      ["latest_report", "running"],
      ["latest_report", "done"],
    ]);
    const last = list.at(-1) as { type: string; data: ChatBody };
    expect(last.type).toBe("result");
    expect(last.data.trace[0]?.tool).toBe("latest_report");
    expect(typeof last.data.message).toBe("string");
  });

  it("refuses before the stream starts, and reports a later failure inside it", async () => {
    const ada = await harness.signUp("stream-error@example.com");
    const refused = await ask(ada, { workspaceId: "ws_missing" }, { accept: "text/event-stream" });
    expect(refused.status).toBe(404);

    const failed = await ask(
      ada,
      { conversationId: "aic_missing" },
      { accept: "text/event-stream" }
    );
    const last = (await events(failed)).at(-1);
    expect(last).toMatchObject({ type: "error", status: 404, code: "conversation_not_found" });
  });
});

describe("without a model", () => {
  it("says so and answers nothing", async () => {
    const bare = await bootstrap({ AI_KEYS_SECRET: "0123456789abcdef0123456789abcdef" });
    const ada = await bare.signUp("no-model@example.com");
    const response = await bare.request("/api/v1/ai/chat", {
      method: "POST",
      cookie: ada.cookie,
      headers: { accept: "text/event-stream" },
      body: JSON.stringify({ workspaceId: ada.workspaceId, message: "Où en suis-je ?" }),
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string }; message?: string };
    expect(body.error.code).toBe("ai_not_configured");
    expect(body.message).toBeUndefined();
  });
});

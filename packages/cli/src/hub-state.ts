import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { loadConfig } from "@proofcore/config";
import type { ProofCoreConfig, TestRun } from "@proofcore/contracts";
import { tr } from "./lang.js";

export interface HubCloud {
  state: "signed-out" | "loading" | "ready" | "error";
  email?: string;
  planName?: string;
  entitled?: boolean;
  projects?: number;
  runs?: number;
  error?: string;
}

export interface HubModule {
  id: "world" | "flow" | "exit" | "fail" | "clean";
  label: string;
  description: string;
  enabled: boolean;
  ready: boolean;
  detail: string;
  command: string;
  action: { kind: "run"; argv: string[] } | { kind: "prompt"; text: string };
}

export interface HubRunModule {
  module: string;
  passed: number;
  failed: number;
  warnings: number;
  errors: number;
  skipped: number;
  total: number;
}

export interface HubLastRun {
  status: string;
  startedAt: string;
  durationMs: number;
  findings: number;
  modules: HubRunModule[];
}

export interface HubSyncState {
  configured: boolean;
  apiUrl: string | null;
  tokenEnvVar: string;
  tokenPresent: boolean;
  reportPath: string;
  reportExists: boolean;
}

export interface HubSnapshot {
  version: string;
  workspace: string;
  account: string;
  model: string;
  config: { path: string; projectName: string; baseUrl: string } | null;
  configError: string | null;
  modules: HubModule[];
  lastRun: HubLastRun | null;
  sync: HubSyncState;
  cloud: HubCloud;
}

interface ModuleSeed {
  id: HubModule["id"];
  label: string;
  description: string;
  command: string;
}

const CORE_MODULES: ModuleSeed[] = [
  {
    id: "world",
    label: "WORLD",
    description: tr(
      "Langues, appareils et données difficiles.",
      "Compatibility across locales, devices and hostile data."
    ),
    command: "proofcore world",
  },
  {
    id: "flow",
    label: "FLOW",
    description: tr(
      "Paiement, webhooks, reprises et commandes.",
      "Checkout, webhooks, retries and order state."
    ),
    command: "proofcore flow",
  },
  {
    id: "exit",
    label: "EXIT",
    description: tr(
      "Exports, réimports et rapports fidèles.",
      "Exports, re-imports and reports that must round-trip."
    ),
    command: "proofcore exit",
  },
];

const AUDIT_MODULES: ModuleSeed[] = [
  {
    id: "fail",
    label: "FAIL",
    description: tr("Audit de sécurité d'une adresse.", "Security audit against a URL, on demand."),
    command: "proofcore fail <url>",
  },
  {
    id: "clean",
    label: "CLEAN",
    description: tr(
      "Audit de l'interface d'une adresse.",
      "Interface quality audit against a URL, on demand."
    ),
    command: "proofcore clean <url>",
  },
];

function targetDetail(
  id: HubModule["id"],
  config: ProofCoreConfig
): { ready: boolean; detail: string } {
  switch (id) {
    case "world": {
      const target = config.modules.world.target;
      if (target.kind === "none") {
        return {
          ready: false,
          detail: tr(
            "aucune cible reliée : rien ne sera testé",
            "no target configured — cases will be SKIPPED"
          ),
        };
      }
      if (target.kind === "http" && !target.submitUrl) {
        return {
          ready: false,
          detail: tr(
            "target.kind = http, mais submitUrl manque",
            "target.kind = http but submitUrl is missing"
          ),
        };
      }
      return {
        ready: true,
        detail: target.submitUrl ? `http · ${target.submitUrl}` : `${target.kind} target`,
      };
    }
    case "flow": {
      const target = config.modules.flow.target;
      if (!target?.checkoutUrl) {
        return {
          ready: false,
          detail: tr(
            "checkoutUrl manque : rien ne sera testé",
            "no checkoutUrl configured — cases will be SKIPPED"
          ),
        };
      }
      const missing = [
        target.orderUrlTemplate ? null : "orderUrlTemplate",
        target.webhookUrl ? null : "webhookUrl",
      ].filter(Boolean);
      return missing.length === 0
        ? { ready: true, detail: `checkout · ${target.checkoutUrl}` }
        : {
            ready: false,
            detail: tr(
              `paiement relié ; il manque ${missing.join(", ")}`,
              `checkout set; missing ${missing.join(", ")}`
            ),
          };
    }
    case "exit": {
      const source = config.modules.exit.exportSource;
      return source
        ? { ready: true, detail: `${source.kind} export · ${source.value}` }
        : {
            ready: false,
            detail: tr(
              "exportSource manque : rien ne sera testé",
              "no exportSource configured — cases will be SKIPPED"
            ),
          };
    }
    default:
      return { ready: true, detail: tr("à la demande", "on demand") };
  }
}

export function buildModules(config?: ProofCoreConfig): HubModule[] {
  const modules: HubModule[] = [];
  for (const seed of CORE_MODULES) {
    if (!config) {
      modules.push({
        ...seed,
        enabled: false,
        ready: false,
        detail: tr("pas de proofcore.config.ts", "no proofcore.config.ts"),
        action: { kind: "run", argv: ["test", "--module", seed.id] },
      });
      continue;
    }
    const enabled =
      config.enabledModules.includes(seed.id) &&
      Boolean(config.modules[seed.id as "world" | "flow" | "exit"]?.enabled);
    const state = targetDetail(seed.id, config);
    modules.push({
      ...seed,
      enabled,
      ready: enabled && state.ready,
      detail: enabled
        ? state.detail
        : tr("désactivé dans proofcore.config.ts", "disabled in proofcore.config.ts"),
      action: { kind: "run", argv: ["test", "--module", seed.id] },
    });
  }
  for (const seed of AUDIT_MODULES) {
    modules.push({
      ...seed,
      enabled: true,
      ready: true,
      detail: tr("à la demande · donnez une adresse", "on demand · needs a URL"),
      action: { kind: "prompt", text: `/ ${seed.id}`.replace("/ ", "/") },
    });
  }
  return modules;
}

function moduleTotals(run: TestRun): HubRunModule[] {
  return run.moduleRuns.map((moduleRun) => ({
    module: moduleRun.module,
    passed: moduleRun.totals.passed,
    failed: moduleRun.totals.failed,
    warnings: moduleRun.totals.warnings,
    errors: moduleRun.totals.errors,
    skipped: moduleRun.totals.skipped,
    total: moduleRun.totals.total,
  }));
}

async function readLastRun(path: string): Promise<HubLastRun | null> {
  if (!existsSync(path)) return null;
  try {
    const run = JSON.parse(await readFile(path, "utf8")) as TestRun;
    if (!run || typeof run !== "object" || !Array.isArray(run.moduleRuns)) return null;
    return {
      status: String(run.status ?? "UNKNOWN"),
      startedAt: String(run.startedAt ?? ""),
      durationMs: Number(run.durationMs ?? 0),
      findings: Array.isArray(run.findings) ? run.findings.length : 0,
      modules: moduleTotals(run),
    };
  } catch {
    return null;
  }
}

export async function buildHubSnapshot(input: {
  cwd: string;
  version: string;
  account: string;
  model: string;
  cloud: HubCloud;
}): Promise<HubSnapshot> {
  let loaded: Awaited<ReturnType<typeof loadConfig>> | null = null;
  let configError: string | null = null;
  try {
    loaded = await loadConfig({ cwd: input.cwd, skipValidation: true });
  } catch (error) {
    configError = error instanceof Error ? error.message : String(error);
  }

  const config = loaded?.config;
  const reportPath = resolve(
    loaded?.root ?? input.cwd,
    config?.output.dir ?? ".proofcore/reports",
    config?.output.jsonFile ?? "run.json"
  );
  const tokenEnvVar = config?.sync.tokenEnvVar ?? "PROOFCORE_PROJECT_TOKEN";

  return {
    version: input.version,
    workspace: basename(input.cwd),
    account: input.account,
    model: input.model,
    config: config
      ? {
          path: basename(loaded?.path ?? "proofcore.config.ts"),
          projectName: config.project.name,
          baseUrl: config.project.baseUrl,
        }
      : null,
    configError,
    modules: buildModules(config),
    lastRun: await readLastRun(reportPath),
    sync: {
      configured: Boolean(config?.sync.enabled && config.sync.apiUrl),
      apiUrl: config?.sync.apiUrl ?? null,
      tokenEnvVar,
      tokenPresent: Boolean(process.env[tokenEnvVar]),
      reportPath,
      reportExists: existsSync(reportPath),
    },
    cloud: input.cloud,
  };
}

import type { LoginQuestion, PageRenderer, ScanModule, VisitInput } from "@proofcore/core";
import { type ErrorCategory, ProofCoreError } from "@proofcore/core";
import { Hono } from "hono";
import { stream } from "hono/streaming";
import type { BrowserAgent } from "./browser-agent.js";
import type { LocalScenarioInput } from "./http/services.js";
import type { AskLogin, RunScan, ScanBody } from "./scan-service.js";
import { runScan, scannable } from "./scan-service.js";
import type { ScenarioReport } from "./scenario.js";

/**
 * The scan, on a machine of its own.
 *
 * The hosted API runs where a request may open few addresses and a browser only minutes a
 * day, shared by everyone: enough for a page, not for a whole site. This file is both ends
 * of the line to a machine that has a browser and no such limits. The accounts, the quotas
 * and the reports stay with the API; the engine receives one scan, answers with what it
 * sees, and keeps nothing.
 *
 * One JSON value per line. The engine speaks on the response; when it needs an answer (an
 * account, a choice by the model) it says so on a line and the API posts it back.
 */
type Visit = NonNullable<Parameters<RunScan>[4]>;
type Progress = Parameters<NonNullable<Parameters<RunScan>[2]>>[0];
type PlanInput = Parameters<NonNullable<VisitInput["plan"]>>[0];
type Step = Parameters<NonNullable<Visit["onStep"]>>[0];
type View = Parameters<NonNullable<Visit["onView"]>>[0];
type Outcome = Awaited<ReturnType<RunScan>>;

type Line =
  | { type: "progress"; event: Progress }
  | { type: "step"; step: Step }
  | { type: "view"; view: View }
  | { type: "login"; id: string; question: LoginQuestion }
  | { type: "plan"; id: string; input: PlanInput }
  | { type: "pulse" }
  | { type: "result"; outcome: Outcome }
  | { type: "error"; message: string };

interface EngineRequest {
  body: ScanBody & { modules?: ScanModule[] };
  /** What the caller can answer. The engine asks for nothing else. */
  login: boolean;
  plan: boolean;
}

const PULSE_MS = 15_000;
/** Longer than the person's own delay (180 s): the API always closes the question first. */
const ANSWER_MS = 200_000;
/** Scans read at once. Past this number the engine says it is busy. */
const MAX_SCANS = 12;

async function sameSecret(given: string, expected: string): Promise<boolean> {
  const digest = async (value: string) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  return difference === 0;
}

export interface EngineOptions {
  secret: string;
  renderer?: PageRenderer;
  /** The browser an assistant or a person drives, and the one FLOW replays a journey in. */
  agent?: BrowserAgent;
  scenario?: (input: LocalScenarioInput) => Promise<ScenarioReport>;
  /** Reaches the public internet only: see `public-network.ts`. */
  network: typeof fetch;
}

/** The engine's side: `/engine/scan` and the answers it waits for. */
export function scanEngine(options: EngineOptions): Hono {
  if (options.secret.length < 32)
    throw new Error("The scan engine needs a secret of 32 characters.");
  const app = new Hono();
  const waiting = new Map<string, (value: unknown) => void>();
  let running = 0;

  app.get("/engine/health", (c) => c.json({ status: "ok", running }));

  app.use("/engine/*", async (c, next) => {
    const given = c.req.header("authorization")?.replace(/^Bearer /, "") ?? "";
    if (!(await sameSecret(given, options.secret))) return c.json({ error: "unauthorized" }, 401);
    await next();
  });

  app.post("/engine/answers/:id", async (c) => {
    const settle = waiting.get(c.req.param("id"));
    if (!settle) return c.json({ error: "not_found" }, 404);
    const { value } = await c.req.json<{ value: unknown }>();
    settle(value);
    return c.body(null, 204);
  });

  /** One call of the driven browser: the method's own arguments in, its own answer out. */
  app.post("/engine/browser/:method", async (c) => {
    const method = c.req.param("method");
    const input = await c.req.json();
    const { agent, scenario } = options;
    const calls: Record<string, (() => Promise<unknown>) | undefined> = {
      ...(agent
        ? {
            open: () => agent.open(input),
            act: () => agent.act(input),
            read: () => agent.read(input),
            control: () => agent.control(input),
            close: () => agent.close(input),
          }
        : {}),
      ...(scenario ? { scenario: () => scenario(input) } : {}),
    };
    const call = Object.hasOwn(calls, method) ? calls[method] : undefined;
    if (!call) return c.json({ error: "not_found" }, 404);
    try {
      const address = input.action?.kind === "navigate" ? input.action.url : input.url;
      if (address !== undefined) scannable(String(address));
      return c.json({ value: (await call()) ?? null });
    } catch (error) {
      const known = error instanceof ProofCoreError ? error : null;
      return c.json(
        {
          error: {
            message: error instanceof Error ? error.message : "the browser failed",
            category: known?.category ?? "NETWORK",
            code: known?.code ?? "browser_failed",
          },
        },
        422
      );
    }
  });

  app.post("/engine/scan", async (c) => {
    const request = await c.req.json<EngineRequest>();
    let target: URL;
    try {
      target = scannable(request.body.url);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "refused" }, 400);
    }
    if (running >= MAX_SCANS) return c.json({ error: "busy" }, 503);
    running += 1;
    c.header("content-type", "application/x-ndjson");
    c.header("X-Accel-Buffering", "no");

    return stream(c, async (out) => {
      const gone = new AbortController();
      out.onAbort(() => gone.abort(new Error("Nobody is waiting for this scan any more.")));
      const send = (line: Line) => out.write(`${JSON.stringify(line)}\n`).then(() => undefined);
      const tell = (line: Line) => void send(line).catch(() => undefined);
      const pulse = setInterval(() => tell({ type: "pulse" }), PULSE_MS);

      const ask = async <T>(line: (id: string) => Line): Promise<T | null> => {
        const id = crypto.randomUUID();
        return new Promise<T | null>((resolve) => {
          const settle = (value: unknown) => {
            clearTimeout(timer);
            gone.signal.removeEventListener("abort", nobody);
            waiting.delete(id);
            resolve((value ?? null) as T | null);
          };
          const nobody = () => settle(null);
          const timer = setTimeout(nobody, ANSWER_MS);
          gone.signal.addEventListener("abort", nobody);
          waiting.set(id, settle);
          if (gone.signal.aborted) return nobody();
          void send(line(id)).catch(nobody);
        });
      };

      // When the caller leaves, the next address is not opened and the scan ends by itself.
      const network: typeof fetch = (input, init) => {
        gone.signal.throwIfAborted();
        return options.network(input, init);
      };

      try {
        const outcome = await runScan(
          request.body,
          target,
          (event) => tell({ type: "progress", event }),
          options.renderer,
          {
            onStep: (step) => tell({ type: "step", step }),
            onView: (view) => tell({ type: "view", view }),
            ...(request.plan
              ? { plan: (input: PlanInput) => ask((id) => ({ type: "plan", id, input })) }
              : {}),
          },
          request.login ? (question) => ask((id) => ({ type: "login", id, question })) : undefined,
          network
        );
        await send({ type: "result", outcome });
      } catch (error) {
        const message = error instanceof Error ? error.message : "unknown error";
        await send({ type: "error", message }).catch(() => undefined);
      } finally {
        clearInterval(pulse);
        running -= 1;
      }
    });
  });

  return app;
}

async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator<Line> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      const parts = (rest + decoder.decode(value, { stream: true })).split("\n");
      rest = parts.pop() ?? "";
      for (const part of parts) if (part) yield JSON.parse(part) as Line;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

interface Engine {
  url: string;
  secret: string;
  fetchImpl?: typeof fetch;
}

const caller = (engine: Engine) => (path: string, body: unknown) =>
  (engine.fetchImpl ?? fetch)(new URL(path, engine.url).toString(), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${engine.secret}`,
    },
    body: JSON.stringify(body),
  });

/** The driven browser, on the engine's machine. Same interface as a local one. */
export function remoteBrowser(engine: Engine): {
  agent: BrowserAgent;
  scenario: (input: LocalScenarioInput) => Promise<ScenarioReport>;
} {
  const post = caller(engine);
  const call =
    <I, O>(method: string) =>
    async (input: I): Promise<O> => {
      const response = await post(`/engine/browser/${method}`, input);
      const answer = (await response.json().catch(() => ({}))) as {
        value?: O;
        error?: { message?: string; category?: ErrorCategory; code?: string };
      };
      if (response.ok) return answer.value as O;
      throw new ProofCoreError({
        message: answer.error?.message ?? "The browser is not available right now.",
        category: answer.error?.category ?? "NETWORK",
        code: answer.error?.code ?? "browser_unavailable",
      });
    };
  return {
    agent: {
      open: call("open"),
      act: call("act"),
      read: call("read"),
      control: call("control"),
      close: call("close"),
    },
    scenario: call("scenario"),
  };
}

/**
 * The API's side: the same call as `runScan`, made by the engine.
 *
 * An engine that cannot be reached costs nothing: the scan runs here, as before. One that
 * stops half-way is an error, because starting again would ask the person twice.
 */
export function remoteScan(engine: Engine): RunScan {
  const post = caller(engine);

  return async (body, target, onProgress, shared, visit = {}, askLogin) => {
    const request: EngineRequest = {
      body: { ...body, url: target.toString() },
      login: askLogin !== undefined,
      plan: visit.plan !== undefined,
    };
    const response = await post("/engine/scan", request).catch(() => null);
    if (!response?.ok || !response.body) {
      console.error(
        `[scan] engine unavailable (${response?.status ?? "no answer"}), scanning here`
      );
      await response?.body?.cancel().catch(() => undefined);
      return runScan(body, target, onProgress, shared, visit, askLogin);
    }

    const answer = async (id: string, value: Promise<unknown> | undefined) => {
      const given = await Promise.resolve(value).catch(() => null);
      await post(`/engine/answers/${id}`, { value: given ?? null });
    };
    const answers: Promise<void>[] = [];
    for await (const line of lines(response.body)) {
      if (line.type === "progress") onProgress?.(line.event);
      else if (line.type === "step") void visit.onStep?.(line.step);
      else if (line.type === "view") visit.onView?.(line.view);
      else if (line.type === "login") {
        answers.push(answer(line.id, (askLogin as AskLogin)(line.question)).catch(() => undefined));
      } else if (line.type === "plan") {
        answers.push(answer(line.id, visit.plan?.(line.input)).catch(() => undefined));
      } else if (line.type === "error") throw new Error(line.message);
      else if (line.type === "result") {
        await Promise.all(answers);
        return line.outcome;
      }
    }
    throw new Error("the scan engine stopped before the end");
  };
}

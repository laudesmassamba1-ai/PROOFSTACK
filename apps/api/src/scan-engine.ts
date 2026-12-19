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

export interface EngineRequest {
  body: ScanBody & { modules?: ScanModule[] };
  /** What the caller can answer. The engine asks for nothing else. */
  login: boolean;
  plan: boolean;
  /** False for a reading without a browser: what a crowd of free previews asks for. */
  render?: boolean;
}

const PULSE_MS = 15_000;
/** Longer than the person's own delay (180 s): the API always closes the question first. */
const ANSWER_MS = 200_000;
/**
 * Scans read at once. Most of a scan waits for the network, so this is not the number of
 * browsers (those are counted in `local-renderer.ts`); the others wait their turn in line.
 */
const MAX_SCANS = Math.max(1, Number(process.env.SCAN_ENGINE_ACTIVE ?? 24));
/** A line this long is a machine in trouble: past it the engine says it is busy. */
const MAX_WAITING = 30_000;
/** How long a finished scan answers the same request again, for the next person. */
const SHARE_MS = 5 * 60_000;
const MAX_KEPT = 100;
/** Lines a late viewer is replayed; pictures beyond the last few are not worth the memory. */
const REPLAY_LINES = 400;
const REPLAY_VIEWS = 4;
const POSITION_MS = 5_000;

export class EngineBusy extends Error {
  constructor() {
    super("PROOFCORE is reading a great many sites right now: try again in a minute.");
    this.name = "EngineBusy";
  }
}

/**
 * A scan anyone could have asked for — an address, its modules, how deep — is the same scan
 * for everyone who asks it at the same time. A scan with an account, headers, a token or a
 * question to answer belongs to one person and is never shared.
 */
export function shareKey(request: EngineRequest): string | null {
  if (request.login || request.plan) return null;
  const { url, crawl, modules, projectId: _project, ...rest } = request.body;
  if (Object.values(rest).some((value) => value !== undefined)) return null;
  let address: string;
  try {
    address = new URL(url).toString();
  } catch {
    return null;
  }
  return JSON.stringify([
    address,
    crawl ?? null,
    modules ? [...modules].sort() : null,
    request.render !== false,
  ]);
}

interface SharedRun {
  lines: Line[];
  listeners: Set<(line: Line) => void>;
  viewers: number;
  done: Promise<void>;
  finishedAt: number | null;
  stop: AbortController;
}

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
  const queue: (() => void)[] = [];
  const shared = new Map<string, SharedRun>();

  /** A place among the scans being read, after those that came first. */
  async function turn(position: (ahead: number) => void, signal: AbortSignal): Promise<() => void> {
    if (running >= MAX_SCANS) {
      if (queue.length >= MAX_WAITING) throw new EngineBusy();
      await new Promise<void>((resolve, reject) => {
        const go = () => {
          clearInterval(timer);
          signal.removeEventListener("abort", leave);
          resolve();
        };
        const leave = () => {
          clearInterval(timer);
          const at = queue.indexOf(go);
          if (at >= 0) queue.splice(at, 1);
          reject(signal.reason);
        };
        queue.push(go);
        position(queue.length);
        const timer = setInterval(() => position(queue.indexOf(go) + 1), POSITION_MS);
        signal.addEventListener("abort", leave, { once: true });
      });
    }
    running += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      running -= 1;
      queue.shift()?.();
    };
  }

  const inLine = (ahead: number): Line => ({
    type: "progress",
    event: { step: "scan", message: `waiting for its turn: ${ahead} scan(s) ahead` },
  });

  function forget(): void {
    const now = Date.now();
    const finished = [...shared].filter(([, run]) => run.finishedAt !== null);
    for (const [key, run] of finished) {
      if (now - (run.finishedAt as number) > SHARE_MS) shared.delete(key);
    }
    const kept = finished.filter(([key]) => shared.has(key));
    for (const [key] of kept.slice(0, Math.max(0, kept.length - MAX_KEPT))) shared.delete(key);
  }

  function startShared(key: string, request: EngineRequest, target: URL): SharedRun {
    const run: SharedRun = {
      lines: [],
      listeners: new Set(),
      viewers: 0,
      done: Promise.resolve(),
      finishedAt: null,
      stop: new AbortController(),
    };
    const broadcast = (line: Line, keep = true) => {
      if (keep) {
        run.lines.push(line);
        const views = run.lines.filter((kept) => kept.type === "view");
        if (views.length > REPLAY_VIEWS) run.lines.splice(run.lines.indexOf(views[0] as Line), 1);
        if (run.lines.length > REPLAY_LINES) run.lines.splice(0, run.lines.length - REPLAY_LINES);
      }
      for (const listener of run.listeners) listener(line);
    };
    const network: typeof fetch = (input, init) => {
      run.stop.signal.throwIfAborted();
      return options.network(input, init);
    };
    run.done = (async () => {
      let release: (() => void) | null = null;
      try {
        release = await turn((ahead) => broadcast(inLine(ahead), false), run.stop.signal);
        const outcome = await runScan(
          request.body,
          target,
          (event) => broadcast({ type: "progress", event }),
          request.render === false ? undefined : options.renderer,
          {
            onStep: (step) => broadcast({ type: "step", step }),
            onView: (view) => broadcast({ type: "view", view }),
          },
          undefined,
          network
        );
        broadcast({ type: "result", outcome });
        run.finishedAt = Date.now();
      } catch (error) {
        shared.delete(key);
        broadcast({
          type: "error",
          message: error instanceof Error ? error.message : "unknown error",
        });
      } finally {
        release?.();
      }
    })();
    shared.set(key, run);
    return run;
  }

  /** Everything the scan said so far, then the rest as it comes. */
  async function follow(
    key: string,
    run: SharedRun,
    send: (line: Line) => void,
    signal: AbortSignal
  ): Promise<void> {
    for (const line of run.lines) send(line);
    if (run.finishedAt !== null) return;
    run.viewers += 1;
    run.listeners.add(send);
    const left = new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
    try {
      await Promise.race([run.done, left]);
    } finally {
      run.listeners.delete(send);
      run.viewers -= 1;
      // Nobody is waiting for it any more: the scan stops, and the next person starts afresh.
      if (run.viewers === 0 && run.finishedAt === null) {
        run.stop.abort(new Error("Nobody is waiting for this scan any more."));
        if (shared.get(key) === run) shared.delete(key);
      }
    }
  }

  app.get("/engine/health", (c) =>
    c.json({ status: "ok", running, waiting: queue.length, shared: shared.size })
  );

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
    forget();
    const key = shareKey(request);
    const joins = key !== null && shared.has(key);
    if (!joins && running >= MAX_SCANS && queue.length >= MAX_WAITING) {
      return c.json({ error: "busy" }, 503);
    }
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

      let release: (() => void) | null = null;
      try {
        if (key !== null) {
          // In order, and all of it written before the stream closes.
          let written: Promise<void> = Promise.resolve();
          const inOrder = (line: Line) => {
            written = written.then(() => send(line)).catch(() => undefined);
          };
          const run = shared.get(key) ?? startShared(key, request, target);
          await follow(key, run, inOrder, gone.signal);
          await written;
          return;
        }
        release = await turn((ahead) => tell(inLine(ahead)), gone.signal);
        const outcome = await runScan(
          request.body,
          target,
          (event) => tell({ type: "progress", event }),
          request.render === false ? undefined : options.renderer,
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
        release?.();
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
      render: shared !== undefined,
    };
    const response = await post("/engine/scan", request).catch(() => null);
    if (!response?.ok || !response.body) {
      await response?.body?.cancel().catch(() => undefined);
      // A busy engine is not a missing one: scanning here would take the API down with it.
      if (response?.status === 503) throw new EngineBusy();
      console.error(
        `[scan] engine unavailable (${response?.status ?? "no answer"}), scanning here`
      );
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

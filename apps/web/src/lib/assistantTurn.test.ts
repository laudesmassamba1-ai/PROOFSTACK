import { afterEach, describe, expect, it, vi } from "vitest";
import {
  askAssistant,
  contextOfScreen,
  periodOf,
  stepFailed,
  suggestionsFor,
  takeEvents,
  toolName,
  turnActions,
} from "./assistantTurn.js";

afterEach(() => vi.unstubAllGlobals());

const listener = () => {
  const seen: string[] = [];
  return {
    seen,
    onStep: (index: number, step: { tool: string; status: string }) =>
      seen.push(`${index}:${step.tool}:${step.status}`),
    onPhase: (phase: string) => seen.push(phase),
  };
};

function answer(body: string, type: string, status = 200): void {
  vi.stubGlobal(
    "fetch",
    async () => new Response(body, { status, headers: { "content-type": type } })
  );
}
const sse = (...events: unknown[]) =>
  events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");

describe("askAssistant", () => {
  it("reports each step in order, then the answer", async () => {
    answer(
      sse(
        { type: "phase", phase: "model" },
        { type: "tool", index: 0, tool: "latest_report", status: "running" },
        { type: "tool", index: 0, tool: "latest_report", status: "done", summary: "3 points" },
        { type: "result", data: { message: "Voici." } }
      ),
      "text/event-stream"
    );
    const events = listener();
    const reply = await askAssistant<{ message: string }>({}, events);
    expect(events.seen).toEqual(["model", "0:latest_report:running", "0:latest_report:done"]);
    expect(reply).toMatchObject({ ok: true, data: { message: "Voici." } });
  });

  it("returns a failure met inside the stream with its code", async () => {
    answer(
      sse({ type: "error", status: 504, code: "ai_timeout", message: "Trop long" }),
      "text/event-stream"
    );
    const reply = await askAssistant<{ error?: { code: string } }>({}, listener());
    expect(reply).toMatchObject({
      ok: false,
      status: 504,
      data: { error: { code: "ai_timeout" } },
    });
  });

  it("reads a server that answers in one piece, and a refusal that is not JSON", async () => {
    answer(JSON.stringify({ message: "Voici." }), "application/json");
    expect((await askAssistant({}, listener())).data).toEqual({ message: "Voici." });
    answer("<html>bad gateway</html>", "text/html", 502);
    expect(await askAssistant({}, listener())).toMatchObject({ ok: false, status: 502 });
  });

  it("does not present a cut connection as an answer", async () => {
    answer(sse({ type: "phase", phase: "model" }), "text/event-stream");
    await expect(askAssistant({}, listener())).rejects.toThrow("assistant_stream_incomplete");
  });

  it("keeps an event cut between two chunks for the next one", () => {
    const first = takeEvents('data: {"type":"phase","phase":"model"}\n\ndata: {"ty');
    expect(first.events).toHaveLength(1);
    expect(takeEvents(`${first.rest}pe":"result"}\n\n`).events).toEqual([{ type: "result" }]);
  });
});

describe("what the screen suggests", () => {
  it("reads the open report and the open site from the address", () => {
    expect(contextOfScreen("/app/scan", "?audit=aud_1")).toEqual({
      kind: "report",
      auditId: "aud_1",
    });
    expect(contextOfScreen("/app/projects/prj_1", "")).toEqual({
      kind: "project",
      projectId: "prj_1",
    });
    expect(contextOfScreen("/app/projects", "")).toBeNull();
  });

  it("changes with the screen, and proposes a scan when nothing was measured", () => {
    const report = suggestionsFor({ kind: "report" }, true);
    const module = suggestionsFor({ kind: "module" }, true);
    expect(report).not.toEqual(module);
    expect(suggestionsFor({ hasReport: false }, true)[0]).toContain("premier scan");
  });
});

describe("words and actions", () => {
  it("names a known tool, and shows an unknown one as it is", () => {
    expect(toolName("latest_report", true)).toBe("Dernier rapport");
    expect(toolName("brand_new_tool", true)).toBe("brand_new_tool");
  });

  it("does not count a refusal as a measurement", () => {
    expect(stepFailed("tool error · timeout")).toBe(true);
    expect(stepFailed("refusé (lecture seule dans cet espace)")).toBe(true);
    expect(stepFailed("3 point(s) ouvert(s)")).toBe(false);
  });

  it("offers the same action once", () => {
    const report = { kind: "report", auditId: "a", url: "https://x.test" } as const;
    expect(turnActions([{ actions: [report] }, { actions: [report] }, {}])).toEqual([report]);
  });

  it("files a conversation under the reader's own days", () => {
    const now = new Date(2026, 11, 14, 9);
    expect(periodOf(new Date(2026, 11, 14, 1).toISOString(), now)).toBe("today");
    expect(periodOf(new Date(2026, 11, 13, 23).toISOString(), now)).toBe("yesterday");
    expect(periodOf(new Date(2026, 11, 9).toISOString(), now)).toBe("week");
    expect(periodOf(new Date(2026, 9, 1).toISOString(), now)).toBe("older");
  });
});

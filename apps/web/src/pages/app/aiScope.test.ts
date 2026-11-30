import { describe, expect, it } from "vitest";
import { memoryQuery, splitAnswer, usageLine } from "./aiScope.js";

describe("memoryQuery", () => {
  it("lists the whole workspace when no project is chosen", () => {
    expect(memoryQuery("ws_1")).toBe("workspaceId=ws_1");
  });

  it("adds the project so only its facts and the workspace-wide ones come back", () => {
    expect(memoryQuery("ws_1", "prj_9")).toBe("workspaceId=ws_1&projectId=prj_9");
  });

  it("treats an empty project as no project", () => {
    expect(memoryQuery("ws_1", "")).toBe("workspaceId=ws_1");
  });
});

describe("splitAnswer", () => {
  it("keeps facts and interpretation apart", () => {
    const parsed = splitAnswer({
      facts: [{ text: "3 pages checked", source: "analysis_read" }],
      interpretation: "Le tunnel est cassé.",
    });
    expect(parsed).toEqual({
      facts: [{ text: "3 pages checked", source: "analysis_read" }],
      interpretation: "Le tunnel est cassé.",
    });
  });

  it("drops malformed facts instead of showing them as observations", () => {
    const parsed = splitAnswer({
      facts: [null, 42, { text: "" }, { text: "réel", source: 7 }],
      interpretation: "ok",
    });
    expect(parsed.facts).toEqual([{ text: "réel", source: "" }]);
  });

  it("returns nothing when the server sent no answer object", () => {
    expect(splitAnswer(undefined)).toEqual({ facts: [], interpretation: null });
    expect(splitAnswer("texte")).toEqual({ facts: [], interpretation: null });
  });
});

describe("usageLine", () => {
  it("shows the monthly ceiling when the deployment has one", () => {
    expect(usageLine(12, 300, true)).toBe("12 / 300 appels ce mois-ci");
    expect(usageLine(12, 300, false)).toBe("12 / 300 calls this month");
  });

  it("does not invent a ceiling when there is none", () => {
    expect(usageLine(4, null, false)).toBe("4 call(s) this month");
  });
});

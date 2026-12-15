import { describe, expect, it } from "vitest";
import {
  addToTrail,
  closeTrail,
  pagePosition,
  pictureTaken,
  type TrailEntry,
} from "./scanTrail.js";

const step = (key: string, over: Partial<TrailEntry> = {}): TrailEntry => ({
  key,
  kind: key.startsWith("login") ? "login" : key === "measure" ? "measure" : "page",
  status: "running",
  label: key,
  labelEn: key,
  ...over,
});
const play = (...events: TrailEntry[]) => events.reduce<TrailEntry[]>(addToTrail, []);
const states = (trail: TrailEntry[]) => trail.map((entry) => `${entry.key} ${entry.status}`);

describe("the trail on screen", () => {
  it("ends a step when the next one starts", () => {
    expect(
      states(play(step("login:open"), step("login:fill"), step("login:landed", { status: "done" })))
    ).toEqual(["login:open done", "login:fill done", "login:landed done"]);
  });

  it("lets the checks run while the browser goes from page to page", () => {
    const trail = play(
      step("page:a", { status: "done", index: 1, known: 2, title: "A" }),
      step("page:b", { status: "done", index: 2, known: 2 }),
      step("page:a"),
      step("measure", { done: 1, total: 2 })
    );
    expect(states(trail)).toEqual(["page:a running", "page:b done", "measure running"]);
    // Opening it again keeps what was read, and the count says which page is on screen.
    expect(trail[0]).toMatchObject({ title: "A", index: 1 });
    expect(pagePosition(trail)).toEqual({ at: 1, known: 2 });
    const next = pictureTaken(trail, "page:a");
    expect(states(next)).toEqual(["page:a done", "page:b done", "measure running"]);
    expect(pagePosition(next)).toEqual({ at: 2, known: 2 });
  });

  it("marks what was running as failed when the scan failed, and only that", () => {
    const trail = play(step("page:a", { status: "done" }), step("page:b"));
    expect(states(closeTrail(trail, true))).toEqual(["page:a done", "page:b failed"]);
    expect(states(closeTrail(trail, false))).toEqual(["page:a done", "page:b done"]);
  });
});

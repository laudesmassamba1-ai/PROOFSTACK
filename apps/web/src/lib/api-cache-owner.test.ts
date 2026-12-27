import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { claimApiCache } from "./api.js";

const PROJECTS = "proofcore.api-cache.v1:/api/v1/projects";
let values: Map<string, string>;

beforeEach(() => {
  values = new Map();
  vi.stubGlobal("window", {
    localStorage: {
      get length() {
        return values.size;
      },
      key: (index: number) => [...values.keys()][index] ?? null,
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

const session = (id: string) => ({ user: { id } });
const cached = () => [...values.keys()].filter((key) => key.endsWith("/projects"));

function store() {
  values.set(PROJECTS, "secret of the first person");
}

it("keeps the cache of the same person", () => {
  claimApiCache("a", session("a"));
  store();
  claimApiCache("a", session("a"));
  expect(cached()).toHaveLength(1);
});

it("clears it when the session expired", () => {
  claimApiCache("a", session("a"));
  store();
  claimApiCache(null, { user: null });
  expect(cached()).toEqual([]);
});

it("clears it for the next person, whose own session stays readable offline", () => {
  claimApiCache("a", session("a"));
  store();
  claimApiCache("b", session("b"));
  expect(cached()).toEqual([]);
  expect([...values.values()].join()).toContain('"id":"b"');
});

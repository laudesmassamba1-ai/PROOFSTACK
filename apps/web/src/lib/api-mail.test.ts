import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Two things the e-mail console needs from `apiFetch`: the language on screen travels with
 * every call, and an answer asked with "no-store" never lands in this machine's storage.
 */
const store = new Map<string, string>();
vi.stubGlobal("window", {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  },
  dispatchEvent: () => true,
});
vi.stubGlobal("CustomEvent", class {});
vi.stubGlobal("document", { documentElement: { lang: "en" }, cookie: "" });

afterEach(() => {
  store.clear();
});

describe("apiFetch", () => {
  it("sends the interface language and keeps no copy of a no-store answer", async () => {
    const seen: Headers[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        seen.push(new Headers(init.headers));
        return new Response('{"body":"secret"}', { status: 200 });
      })
    );
    const { apiFetch } = await import("./api.js");
    await apiFetch("/api/v1/admin/emails/mail_1", { cache: "no-store" });
    expect(seen[0]?.get("accept-language")).toBe("en");
    expect([...store.values()].join("")).not.toContain("secret");

    await apiFetch("/api/v1/projects");
    expect([...store.values()].join("")).toContain("secret");
  });
});

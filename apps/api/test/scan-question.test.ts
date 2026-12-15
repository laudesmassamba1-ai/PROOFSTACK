import { describe, expect, it } from "vitest";
import { answerScan } from "../../web/src/lib/scanStream.js";
import { askPerson } from "../src/scan-question.js";
import type { AppStore } from "../src/store/app-store.js";

/** A store that keeps what the database would, so the test can read it like a thief. */
function memory() {
  const rows = new Map<string, { user: string; answer: string | null }>();
  const seen: string[] = [];
  const store = {
    openScanQuestion: async (id: string, user: string) => void rows.set(id, { user, answer: null }),
    readScanAnswer: async (id: string) => rows.get(id)?.answer,
    closeScanQuestion: async (id: string) => void rows.delete(id),
  } as unknown as AppStore;
  const post = (id: string, body: string) => {
    seen.push(body);
    const row = rows.get(id);
    if (row) row.answer = body;
  };
  return { rows, seen, store, post };
}

async function reply(
  question: { id: string; publicKey: string },
  answer: object | null,
  post: (id: string, body: string) => void
) {
  const original = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    post(question.id, String(init.body));
    return Response.json({ ok: true });
  }) as typeof fetch;
  try {
    await answerScan(question, answer);
  } finally {
    globalThis.fetch = original;
  }
}

const account = {
  url: "https://site.example/login",
  email: "qa@example.com",
  password: "Secret-é-42",
};

describe("a question asked while the scan runs", () => {
  it("gives the scan the account, and the database nothing readable", async () => {
    const { rows, seen, store, post } = memory();
    const question = await askPerson(store, "usr_1", () => new Date());
    await reply(question, account, post);
    expect(seen.join()).not.toContain("Secret");
    expect(seen.join()).not.toContain(Buffer.from(account.password).toString("base64"));
    expect(await question.answer(() => false)).toEqual(account);
    expect(rows.size).toBe(0);
  });

  it("cannot be opened by another question", async () => {
    const { store, post } = memory();
    const mine = await askPerson(store, "usr_1", () => new Date());
    const other = await askPerson(store, "usr_1", () => new Date());
    await reply({ id: other.id, publicKey: mine.publicKey }, account, post);
    expect(await other.answer(() => false)).toBeNull();
  });

  it("goes on without an account when declined, too late, or abandoned", async () => {
    const { rows, store, post } = memory();
    const declined = await askPerson(store, "usr_1", () => new Date());
    await reply(declined, null, post);
    expect(await declined.answer(() => false)).toBeNull();
    const late = await askPerson(store, "usr_1", () => new Date(), 10);
    expect(await late.answer(() => false)).toBeNull();
    const left = await askPerson(store, "usr_1", () => new Date());
    expect(await left.answer(() => true)).toBeNull();
    expect(rows.size).toBe(0);
  });
});

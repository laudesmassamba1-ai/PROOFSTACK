/**
 * Asking the person something while their scan runs, and waiting for the answer.
 *
 * The stream that asks and the request that answers can land on two different isolates, so the
 * answer goes through the database. It carries a password: the browser encrypts it with a key
 * made for this one question (ECDH P-256, then AES-GCM), the private half stays in the memory
 * of the running scan, and the row is deleted as soon as it is read. The database, its backups
 * and whoever reads them only ever hold ciphertext nobody can open.
 */
import type { AppStore } from "./store/app-store.js";

/** How long a person may take to find their password. */
export const ANSWER_TIME_MS = 180_000;
const POLL_MS = 1_500;
type Key = Awaited<ReturnType<typeof crypto.subtle.importKey>>;
const CURVE = { name: "ECDH", namedCurve: "P-256" } as const;

/** What the browser sends back: its own public key, then the sealed answer. */
export interface SealedAnswer {
  publicKey: string;
  iv: string;
  data: string;
}

const toBase64 = (bytes: ArrayBuffer) => Buffer.from(bytes).toString("base64");
const fromBase64 = (text: string) => new Uint8Array(Buffer.from(text, "base64"));

export interface OpenQuestion {
  id: string;
  publicKey: string;
  /** The decrypted answer, or `null`: skipped, too late, gone, or unreadable. */
  answer(gone: () => boolean): Promise<unknown>;
}

export async function askPerson(
  store: AppStore,
  userId: string,
  clock: () => Date,
  timeMs = ANSWER_TIME_MS
): Promise<OpenQuestion> {
  const pair = (await crypto.subtle.generateKey(CURVE, false, ["deriveKey"])) as {
    publicKey: Key;
    privateKey: Key;
  };
  const publicKey = toBase64((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const id = `ask_${crypto.randomUUID().replaceAll("-", "")}`;
  await store.openScanQuestion(id, userId, new Date(clock().getTime() + timeMs).toISOString());
  return {
    id,
    publicKey,
    async answer(gone) {
      const limit = Date.now() + timeMs;
      try {
        while (Date.now() < limit && !gone()) {
          const raw = await store.readScanAnswer(id);
          if (raw === undefined) return null;
          if (raw !== null) return await open(pair.privateKey, raw);
          await new Promise((resolve) => setTimeout(resolve, POLL_MS));
        }
        return null;
      } finally {
        await store.closeScanQuestion(id).catch(() => undefined);
      }
    },
  };
}

async function open(privateKey: Key, raw: string): Promise<unknown> {
  try {
    const sealed = JSON.parse(raw) as Partial<SealedAnswer>;
    if (!sealed.publicKey || !sealed.iv || !sealed.data) return null;
    const theirs = await crypto.subtle.importKey(
      "raw",
      fromBase64(sealed.publicKey),
      CURVE,
      false,
      []
    );
    const key = await crypto.subtle.deriveKey(
      { name: "ECDH", public: theirs } as Parameters<typeof crypto.subtle.deriveKey>[0],
      privateKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"]
    );
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(sealed.iv) },
      key,
      fromBase64(sealed.data)
    );
    return JSON.parse(new TextDecoder().decode(plain)) as unknown;
  } catch {
    // An answer sealed for another question, or altered on the way: as if none had come.
    return null;
  }
}

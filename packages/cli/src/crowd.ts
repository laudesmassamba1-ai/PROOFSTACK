import { createHmac, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  OwnershipRequired,
  runVisitors,
  type VisitorAccount,
  type VisitorsReport,
} from "@proofcore/core";
import { configDirectory } from "./doctor-env.js";

/**
 * Many signed-in people on a site you own, from this machine.
 *
 * The token a site publishes is made from a key that never leaves this machine: someone who
 * copies it from your page cannot use it from theirs.
 */
export interface CrowdInput {
  url: string;
  accountsFile?: string;
  loginPage?: string;
  pages?: string[];
  visitors?: number;
  concurrency?: number;
  emailField?: string;
  passwordField?: string;
  onProgress?: (line: string) => void;
}

export type CrowdResult =
  | { ok: true; report: VisitorsReport }
  | { ok: false; code: "ownership_required"; token: string; publish: string[] }
  | { ok: false; code: "bad_input"; message: string };

export async function siteToken(origin: string): Promise<string> {
  const file = join(configDirectory(), "crowd.key");
  if (!existsSync(file)) {
    await mkdir(configDirectory(), { recursive: true });
    await writeFile(file, randomBytes(32).toString("hex"), { mode: 0o600, flag: "wx" }).catch(
      () => undefined
    );
  }
  const key = readFileSync(file, "utf8").trim();
  return `pc-crowd-${createHmac("sha256", key).update(origin).digest("hex").slice(0, 32)}`;
}

/** `email,password` per line. A header line, blank lines and `#` comments are skipped. */
export function* readAccounts(text: string): Iterable<VisitorAccount> {
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const at = trimmed.search(/[,;\t]/);
    if (at <= 0) continue;
    const email = trimmed.slice(0, at).trim();
    if (!email.includes("@")) continue;
    yield { email, password: trimmed.slice(at + 1) };
  }
}

export async function runCrowd(input: CrowdInput): Promise<CrowdResult> {
  let origin: string;
  try {
    origin = new URL(input.url).origin;
  } catch {
    return { ok: false, code: "bad_input", message: `"${input.url}" is not an absolute URL` };
  }
  const token = await siteToken(origin);
  let accounts: Iterable<VisitorAccount> | undefined;
  if (input.accountsFile) {
    try {
      accounts = readAccounts(readFileSync(input.accountsFile, "utf8"));
    } catch {
      return { ok: false, code: "bad_input", message: `cannot read ${input.accountsFile}` };
    }
  }
  try {
    const report = await runVisitors({
      url: input.url,
      // This machine's own servers need no proof; the core refuses every other private one.
      allowPrivate: /^https?:\/\/(?:localhost|127\.|\[::1\])/i.test(input.url),
      ownershipToken: token,
      ...(accounts ? { accounts } : {}),
      ...(input.loginPage ? { loginPageUrl: input.loginPage } : {}),
      ...(input.pages?.length ? { pages: input.pages } : {}),
      ...(input.visitors ? { visitors: input.visitors } : {}),
      ...(input.concurrency ? { concurrency: input.concurrency } : {}),
      ...(input.emailField ? { emailField: input.emailField } : {}),
      ...(input.passwordField ? { passwordField: input.passwordField } : {}),
      onProgress: (step) =>
        input.onProgress?.(`${step.phase}: ${step.done} done, ${step.signedIn} signed in`),
    });
    return { ok: true, report };
  } catch (error) {
    if (error instanceof OwnershipRequired) {
      return {
        ok: false,
        code: "ownership_required",
        token,
        publish: [
          `<meta name="proofcore-verification" content="${token}"> in the <head> of ${origin}/`,
          `or the file ${origin}/.well-known/proofcore-verification.txt containing ${token}`,
        ],
      };
    }
    return {
      ok: false,
      code: "bad_input",
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

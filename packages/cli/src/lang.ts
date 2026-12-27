/**
 * The language of the terminal.
 *
 * One language at a time: the CLI used to answer half in English and half in French, on the
 * same screen. French is the default; `PROOFCORE_LANG=en` switches every human line. JSON,
 * exit codes and module names never change: scripts read those.
 */
export type CliLang = "fr" | "en";

export function cliLang(env: NodeJS.ProcessEnv = process.env): CliLang {
  return (env.PROOFCORE_LANG ?? "fr").trim().toLowerCase().startsWith("en") ? "en" : "fr";
}

/** The French sentence, or the English one when the person asked for it. */
export function tr(fr: string, en: string): string {
  return cliLang() === "en" ? en : fr;
}

/** "1 projet", "3 projets": French counts 0 and 1 as singular, English only 1. */
export function count(n: number, fr: [string, string], en: [string, string]): string {
  return cliLang() === "en" ? `${n} ${n === 1 ? en[0] : en[1]}` : `${n} ${n < 2 ? fr[0] : fr[1]}`;
}

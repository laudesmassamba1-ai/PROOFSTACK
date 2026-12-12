/**
 * What a conversation is about, in one line.
 *
 * Two problems, one cause. The history listed the first user message as a title, and the
 * web scan opens every chat with a pasted report: the titles were therefore forty
 * conversations named "Here is the raw result of a PROOFCORE scan…" and an address
 * nobody could tell apart. The report is still what the model reads — it is the title
 * that must describe the question, in the reader's own words.
 */

/** The scan prompt, in the language of the screen. Kept short: it is the question. */
export function scanQuestion(fr: boolean, target: string): string {
  const host = hostOf(target);
  return fr
    ? `Explique-moi le scan de ${host} : les trois problèmes qui coûtent le plus, et dans quel ordre les corriger.`
    : `Explain the scan of ${host}: the three problems that cost the most, and in what order to fix them.`;
}

export function hostOf(value: string): string {
  try {
    const url = new URL(value);
    return url.host.replace(/^www\./, "");
  } catch {
    return (
      value
        .replace(/^https?:\/\//, "")
        .replace(/\/$/, "")
        .slice(0, 60) || value
    );
  }
}

const RAW_REPORT = /(?:here is the raw result|voici le r[ée]sultat brut)/i;
/** The report's own first line: a fact about the scan, not the question that was asked. */
const REPORT_LINE = /^(?:scan de |scan of |analyse de |proo[fc]core scan|constats\b|findings\b)/i;

/**
 * A title a person can recognise.
 *
 * It drops the pasted report — the whole message when the message *is* the report — and
 * keeps the question that precedes it. With no question left, the address the report is
 * about becomes the title: still more useful than the first forty characters of a dump.
 */
export function conversationTitle(message: string, fr = false, max = 60): string {
  const normalised = message.replace(/\r\n?/g, "\n");
  const question = normalised.split(/\n\s*\n/)[0] ?? "";
  const trimmed = question.trim();
  const isPrompt =
    RAW_REPORT.test(trimmed) || /^https?:\/\/\S+$/i.test(trimmed) || REPORT_LINE.test(trimmed);
  if (trimmed.length > 0 && !isPrompt) {
    return truncate(trimmed.replace(/\s+/g, " "), max);
  }
  const target = normalised.match(/https?:\/\/[^\s)"]+/)?.[0] ?? "";
  if (target) return truncate(hostOf(target), max);
  if (trimmed.length > 0) return truncate(trimmed.replace(/\s+/g, " "), max);
  return fr ? "Nouvelle conversation" : "New conversation";
}

function truncate(value: string, max: number): string {
  const clean = value.replace(/[.,;:]$/, "").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

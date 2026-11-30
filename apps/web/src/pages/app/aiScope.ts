/**
 * Pure helpers for the assistant's project scope and fait / interprétation split.
 * Kept free of React so the rules are tested directly (apps/web/src/pages/app/aiScope.test.ts).
 */

/** Query string for `GET /api/v1/ai/memory`. Without a project, every fact of the workspace is listed. */
export function memoryQuery(workspaceId: string, projectId?: string | null): string {
  const params = new URLSearchParams({ workspaceId });
  if (projectId) params.set("projectId", projectId);
  return params.toString();
}

export interface AnswerFact {
  text: string;
  source: string;
}

/**
 * Splits the server's `answer` object into what was observed (`facts`, taken from tool
 * results) and what the model concluded (`interpretation`). Anything malformed is dropped
 * rather than shown as a fact.
 */
export function splitAnswer(answer: unknown): {
  facts: AnswerFact[];
  interpretation: string | null;
} {
  if (!answer || typeof answer !== "object") return { facts: [], interpretation: null };
  const record = answer as { facts?: unknown; interpretation?: unknown };
  const facts = Array.isArray(record.facts)
    ? record.facts.flatMap((item): AnswerFact[] => {
        if (!item || typeof item !== "object") return [];
        const fact = item as { text?: unknown; source?: unknown };
        if (typeof fact.text !== "string" || fact.text.trim() === "") return [];
        return [{ text: fact.text, source: typeof fact.source === "string" ? fact.source : "" }];
      })
    : [];
  const interpretation =
    typeof record.interpretation === "string" && record.interpretation.trim() !== ""
      ? record.interpretation
      : null;
  return { facts, interpretation };
}

/** Human-readable usage line. The price is never computed: the catalogue has none. */
export function usageLine(calls: number, callsPerMonth: number | null, fr: boolean): string {
  if (callsPerMonth === null) {
    return fr ? `${calls} appel(s) ce mois-ci` : `${calls} call(s) this month`;
  }
  return fr
    ? `${calls} / ${callsPerMonth} appels ce mois-ci`
    : `${calls} / ${callsPerMonth} calls this month`;
}

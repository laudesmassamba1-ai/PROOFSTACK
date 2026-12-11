import type { OnboardingEventInput } from "@proofcore/contracts";
import { apiFetch } from "./api.js";

/**
 * First-party funnel events, from any surface.
 *
 * The onboarding screen had this inline; the wall needs the same thing, and two copies of
 * "generate a session id, post fire-and-forget, never let telemetry cost a click" is how
 * the two drift apart. One module, one session id per visit, one rule: a failed event is
 * dropped, never surfaced.
 *
 * The session id is generated here and never stored in a cookie. It groups the screens of
 * one visit; the server keeps only the workspace and user the session already proved.
 */

let sessionId: string | null = null;

function currentSessionId(): string {
  if (sessionId === null) {
    sessionId =
      globalThis.crypto?.randomUUID?.() ??
      `s-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
  return sessionId;
}

/** Reset between visits. Exported for tests; nothing in the app calls it. */
export function resetFunnelSession(): void {
  sessionId = null;
}

/**
 * Send one event. Returns nothing and never throws.
 *
 * Fire-and-forget on purpose: the person came here to get past a limit or save an answer,
 * not to fix our instrumentation. A failed event is a lost row, not a lost click.
 */
export function trackFunnelEvent(
  workspaceId: string | null | undefined,
  event: Omit<OnboardingEventInput, "sessionId">
): void {
  if (!workspaceId) return;
  void apiFetch(`/api/v1/onboarding/events?workspaceId=${encodeURIComponent(workspaceId)}`, {
    method: "POST",
    body: { ...event, sessionId: currentSessionId() },
  }).catch(() => undefined);
}

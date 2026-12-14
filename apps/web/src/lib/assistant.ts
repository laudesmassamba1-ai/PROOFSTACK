/** Opening the assistant from anywhere, with the object the person is looking at. */
export type AssistantContext =
  | { kind: "analysis"; analysisId: string }
  | { kind: "finding"; analysisId: string; findingKey: string }
  | { kind: "module"; module: "world" | "flow" | "exit" | "fail" | "clean" | "offense" }
  | { kind: "project"; projectId: string };

export interface AssistantRequest {
  /** Written in the field, never sent on its own: the person stays the one who asks. */
  message?: string;
  context?: AssistantContext;
  label?: string;
}

const EVENT = "proofcore:assistant";

export function openAssistant(request: AssistantRequest = {}): void {
  window.dispatchEvent(new CustomEvent<AssistantRequest>(EVENT, { detail: request }));
}

export function onAssistantRequest(handler: (request: AssistantRequest) => void): () => void {
  const listener = (event: Event) => handler((event as CustomEvent<AssistantRequest>).detail ?? {});
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

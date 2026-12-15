import { API_BASE, ApiError } from "./api.js";
import type { TrailEntry } from "./scanTrail.js";

/**
 * Le scan, lu en flux.
 *
 * Le serveur écrit chaque étape après l'avoir atteinte : la liste ne peut donc pas
 * avancer pendant qu'il ne fait rien. Une étape affichée correspond à un événement
 * reçu, jamais à une minuterie locale.
 *
 * Ce module est partagé : l'écran d'analyse et la fenêtre d'analyse lisent le même flux,
 * donc les deux disent la même chose au même moment.
 */

export interface ScanStep {
  id: string;
  label: string;
  status: "pending" | "running" | "done" | "failed";
  detail?: string;
  /** Set on the gestures of the browser visit: the module the gesture belongs to. */
  module?: string | null;
  en?: { label: string; detail?: string };
}

/** What the server's browser saw at one moment of the visit. */
export interface ScanView {
  picture: string;
  url: string;
  device: "desktop" | "phone";
  /** The trail entry this picture belongs to. Absent on the gestures of the visit. */
  key?: string;
}

export interface ScanStreamEvents {
  onStep: (step: ScanStep) => void;
  onView?: (view: ScanView) => void;
  /** One step of a site scan: the sign-in, then each page opened. */
  onTrail?: (entry: TrailEntry) => void;
  /** Whether a real browser will use the page, known before the first gesture. */
  onStart?: (start: { browser: boolean }) => void;
}

type StreamMessage = {
  key?: string;
  kind?: string;
  title?: string;
  httpStatus?: number;
  index?: number;
  known?: number;
  done?: number;
  total?: number;
  labelEn?: string;
  detailEn?: string;
  module?: string | null;
  picture?: string;
  url?: string;
  device?: string;
  browser?: boolean;
  type?: string;
  id?: string;
  label?: string;
  status?: ScanStep["status"] | number;
  detail?: string;
  message?: string;
  code?: string;
  audit?: unknown;
  comparison?: unknown;
  preview?: unknown;
};

export interface ScanStreamResult<TAudit, TComparison, TPreview> {
  audit: TAudit;
  comparison: TComparison | null;
  preview: TPreview | null;
}

/** A trail event with everything the window needs, or `null`. */
function readTrail(message: StreamMessage): TrailEntry | null {
  const { key, kind, status, label } = message;
  if (!key || !label) return null;
  if (kind !== "login" && kind !== "page" && kind !== "measure") return null;
  if (status !== "running" && status !== "done" && status !== "failed") return null;
  const entry: TrailEntry = { key, kind, status, label, labelEn: message.labelEn ?? label };
  if (message.url) entry.url = message.url;
  if (message.title) entry.title = message.title;
  for (const field of ["httpStatus", "index", "known", "done", "total"] as const) {
    const value = message[field];
    if (typeof value === "number") entry[field] = value;
  }
  return entry;
}

export async function streamScan<TAudit, TComparison = null, TPreview = null>(
  payload: unknown,
  listener: ((step: ScanStep) => void) | ScanStreamEvents
): Promise<ScanStreamResult<TAudit, TComparison, TPreview>> {
  const events: ScanStreamEvents = typeof listener === "function" ? { onStep: listener } : listener;
  // Un audit de site peut mesurer jusqu'à 2000 pages. Un minuteur fixe a déjà coupé un
  // scan qui envoyait encore de vraies étapes, et l'application annonçait un échec pour
  // un travail terminé. Le budget appartient au serveur ; seul l'utilisateur arrête.
  const controller = new AbortController();
  const response = await fetch(`${API_BASE}/api/v1/audits/stream`, {
    method: "POST",
    headers: { accept: "text/event-stream", "content-type": "application/json" },
    credentials: "include",
    body: JSON.stringify(payload),
    signal: controller.signal,
  });
  if (!response.ok) {
    const text = await response.text();
    let parsed: { error?: { message?: string; code?: string } } | null = null;
    try {
      parsed = JSON.parse(text) as { error?: { message?: string; code?: string } };
    } catch {
      // Un refus qui n'est pas du JSON reste un refus : le statut est la partie fiable.
    }
    throw new ApiError(
      parsed?.error?.message ?? `HTTP ${response.status}`,
      response.status,
      parsed?.error?.code ?? `http_${response.status}`
    );
  }
  if (!response.body) throw new ApiError("The scan stream is unavailable.", 502, "no_stream");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let final: StreamMessage | null = null;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";
    for (const chunk of chunks) {
      const line = chunk.split("\n").find((entry) => entry.startsWith("data:"));
      if (!line) continue;
      let message: StreamMessage;
      try {
        message = JSON.parse(line.slice(5).trim()) as StreamMessage;
      } catch {
        continue;
      }
      if (message.type === "step" && message.id && message.label) {
        events.onStep({
          id: message.id,
          label: message.label,
          status: typeof message.status === "string" ? message.status : "running",
          ...(message.detail ? { detail: message.detail } : {}),
          ...(message.module === undefined ? {} : { module: message.module }),
          ...(message.labelEn
            ? {
                en: {
                  label: message.labelEn,
                  ...(message.detailEn ? { detail: message.detailEn } : {}),
                },
              }
            : {}),
        });
      } else if (message.type === "trail") {
        const entry = readTrail(message);
        if (entry) events.onTrail?.(entry);
      } else if (message.type === "start") {
        events.onStart?.({ browser: message.browser === true });
      } else if (
        message.type === "view" &&
        // Only a picture made by our own server is ever put in an <img>.
        message.picture?.startsWith("data:image/jpeg;base64,")
      ) {
        events.onView?.({
          picture: message.picture,
          url: message.url ?? "",
          device: message.device === "phone" ? "phone" : "desktop",
          ...(message.key ? { key: message.key } : {}),
        });
      } else if (message.type === "error") {
        throw new ApiError(
          message.message ?? "The scan could not run.",
          typeof message.status === "number" ? message.status : 502,
          message.code ?? "scan_failed"
        );
      } else if (message.type === "result" && message.audit) {
        final = message;
      }
    }
  }
  if (!final?.audit) {
    throw new ApiError("The scan stream ended without a result.", 502, "stream_incomplete");
  }
  return {
    audit: final.audit as TAudit,
    comparison: (final.comparison as TComparison | null) ?? null,
    preview: (final.preview as TPreview | null) ?? null,
  };
}

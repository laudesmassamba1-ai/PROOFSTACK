/**
 * When the dashboards are allowed to re-read the server.
 *
 * A dashboard that loads once on mount is a photograph. The person scans a site in another
 * tab, comes back, and reads yesterday's numbers until they hit reload — and the conclusion
 * they draw is "the data never updates". It did update; nobody asked again.
 *
 * Three events are worth a re-read, and only three:
 *  - coming back to the tab after a while (not on every focus: a click in a form would
 *    interrupt typing to redraw the page under the cursor),
 *  - a completed action inside the app (`proofcore:data-changed`), so a scan refreshes the
 *    screens that read its consequences,
 *  - coming back online, where the previous attempt failed.
 *
 * The hook never sets a loading state: a refresh replaces numbers in place. The screen is
 * already painted, and flashing a skeleton over it says "lost" when nothing was lost.
 */
import { useCallback, useEffect, useRef } from "react";

/** Announce that something happened which other screens read. */
export function announceDataChanged(detail?: Record<string, unknown>): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("proofcore:data-changed", { detail: detail ?? {} }));
}

interface RefreshOptions {
  /** Below this delay, a focus is a click, not a return: do not refetch. */
  minIntervalMs?: number;
}

export function useAutoRefresh(
  load: () => Promise<void> | void,
  options: RefreshOptions = {}
): () => void {
  const minInterval = options.minIntervalMs ?? 450;
  const last = useRef(0);
  const loading = useRef(false);

  const refresh = useCallback(() => {
    if (loading.current) return;
    const now = Date.now();
    if (now - last.current < minInterval) return;
    last.current = now;
    loading.current = true;
    try {
      void Promise.resolve(load()).finally(() => {
        loading.current = false;
      });
    } catch {
      loading.current = false;
    }
  }, [load, minInterval]);

  useEffect(() => {
    const onFocus = () => {
      // A tab that comes back is a tab the person left: same as a focus, but it also
      // covers the case where the window was never blurred (mobile app switcher).
      refresh();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const onChanged = () => refresh();
    const onOnline = () => refresh();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("proofcore:data-changed", onChanged);
    window.addEventListener("proofcore:connection", onOnline);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("proofcore:data-changed", onChanged);
      window.removeEventListener("proofcore:connection", onOnline);
    };
  }, [refresh]);

  return refresh;
}

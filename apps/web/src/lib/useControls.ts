import { useEffect, useState } from "react";
import { apiFetch } from "./api.js";

export interface ControlText {
  title: string;
  objective?: string;
  consequence: string;
  fix: string;
  verify?: string;
}

/** The registry's words for each control, by `module:id`, in the current language. */
export function useControls(locale: "fr" | "en"): Record<string, ControlText> {
  const [controls, setControls] = useState<Record<string, ControlText>>({});
  useEffect(() => {
    let alive = true;
    // A failure is silent on purpose: findings keep the engine's own identifier.
    void apiFetch<{ items: (ControlText & { module: string; id: string })[] }>(
      `/api/v1/controls?locale=${locale}`,
      { cache: "no-cache" }
    )
      .then((body) => {
        if (!alive) return;
        setControls(
          Object.fromEntries(body.items.map((item) => [`${item.module}:${item.id}`, item]))
        );
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [locale]);
  return controls;
}

/** "FAIL · hsts" becomes "HSTS", and an unknown control keeps a readable name. */
export function controlName(
  controls: Record<string, ControlText>,
  finding: { fingerprint?: string | null; title: string }
): string {
  return (
    (finding.fingerprint && controls[finding.fingerprint]?.title) ||
    finding.title.replace(/^[A-Z]+ · /, "").replaceAll("_", " ")
  );
}

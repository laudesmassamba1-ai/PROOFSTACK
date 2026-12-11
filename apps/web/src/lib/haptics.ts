export type HapticKind = "selection" | "light" | "medium" | "success" | "warning" | "error";

export const HAPTIC_PATTERNS: Record<HapticKind, number | number[]> = {
  selection: 8,
  light: 12,
  medium: 24,
  success: [14, 36, 22],
  warning: [22, 60, 22],
  error: [30, 50, 30, 50, 40],
};

const STORAGE_KEY = "proofcore.haptics.v1";

const KINDS: readonly HapticKind[] = [
  "selection",
  "light",
  "medium",
  "success",
  "warning",
  "error",
];

export function isHapticKind(value: string | null | undefined): value is HapticKind {
  return value != null && (KINDS as readonly string[]).includes(value);
}

export function getHapticsEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setHapticsEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    /* A blocked storage must not break the control. */
  }
}

export function hapticsSupported(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
}

export function haptic(kind: HapticKind): void {
  if (!getHapticsEnabled() || !hapticsSupported()) return;
  try {
    navigator.vibrate(HAPTIC_PATTERNS[kind]);
  } catch {
    /* Unsupported or refused: haptics are never the only feedback. */
  }
}

export function installHapticDelegation(root: Document = document): () => void {
  const onPointerDown = (event: PointerEvent) => {
    if (!event.isPrimary) return;
    const target =
      event.target instanceof Element ? event.target.closest<HTMLElement>("[data-haptic]") : null;
    if (!target) return;
    if (target.matches(":disabled, [aria-disabled='true']")) return;
    const kind = target.dataset.haptic;
    if (isHapticKind(kind)) haptic(kind);
  };
  root.addEventListener("pointerdown", onPointerDown, { passive: true });
  return () => root.removeEventListener("pointerdown", onPointerDown);
}

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getHapticsEnabled,
  HAPTIC_PATTERNS,
  haptic,
  hapticsSupported,
  isHapticKind,
  setHapticsEnabled,
} from "./haptics.js";

function installStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
    clear: () => values.clear(),
    key: () => null,
    get length() {
      return values.size;
    },
  };
  vi.stubGlobal("window", { localStorage });
  return values;
}

function installVibrate() {
  const vibrate = vi.fn().mockReturnValue(true);
  vi.stubGlobal("navigator", { vibrate });
  return vibrate;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("haptics", () => {
  it("uses one short pattern per documented kind", () => {
    for (const kind of Object.keys(HAPTIC_PATTERNS)) {
      expect(isHapticKind(kind)).toBe(true);
    }
    expect(isHapticKind("off")).toBe(false);
    expect(isHapticKind(null)).toBe(false);
  });

  it("vibrates by default on a supported device", () => {
    installStorage();
    const vibrate = installVibrate();

    haptic("selection");

    expect(vibrate).toHaveBeenCalledWith(HAPTIC_PATTERNS.selection);
  });

  it("stays silent when the person turned haptics off", () => {
    installStorage();
    const vibrate = installVibrate();

    setHapticsEnabled(false);
    expect(getHapticsEnabled()).toBe(false);
    haptic("success");

    expect(vibrate).not.toHaveBeenCalled();
  });

  it("reports whether this browser can vibrate at all", () => {
    vi.stubGlobal("navigator", {});
    expect(hapticsSupported()).toBe(false);

    installVibrate();
    expect(hapticsSupported()).toBe(true);
  });

  it("fails silently when the browser exposes no vibration API", () => {
    installStorage();
    vi.stubGlobal("navigator", {});

    expect(() => haptic("error")).not.toThrow();
  });

  it("does not escape when the vibration call itself throws", () => {
    installStorage();
    const vibrate = vi.fn(() => {
      throw new Error("blocked");
    });
    vi.stubGlobal("navigator", { vibrate });

    expect(() => haptic("light")).not.toThrow();
  });
});

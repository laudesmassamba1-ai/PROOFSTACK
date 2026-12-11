import { describe, expect, it } from "vitest";
import { reconnected } from "./reconnect.js";

describe("reconnect notice", () => {
  it("announces a real offline-to-online transition", () => {
    expect(reconnected(true, false)).toBe(true);
  });

  it("stays quiet without a previous offline state", () => {
    expect(reconnected(false, false)).toBe(false);
    expect(reconnected(false, true)).toBe(false);
    expect(reconnected(true, true)).toBe(false);
  });
});

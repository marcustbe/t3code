import { describe, expect, it } from "vite-plus/test";

import { crispIconBox, crispSeparator, crispStroke, halfPixelStroke } from "./devicePixelGrid";

describe("devicePixelGrid", () => {
  it.each([
    // 172.8% zoom on a 2x screen: 13 and 14px icons share the 48-device-pixel grid box.
    [13, 3.456, 48],
    [14, 3.456, 48],
    [16, 3.456, 55],
    [12, 2, 24],
    [14, 2, 28],
  ])("snaps a %dpx icon at %d dppx to %d device pixels", (size, dpr, devicePixels) => {
    expect(crispIconBox(size, dpr) * dpr).toBeCloseTo(devicePixels, 6);
  });

  it("keeps strokes and separators on whole device pixels", () => {
    expect(crispStroke(1.25, 3.456) * 3.456).toBeCloseTo(4, 6);
    expect(halfPixelStroke(4 / 3.456, 3.456) * 3.456).toBeCloseTo(4, 6);
    expect(halfPixelStroke(4 / 3.456, 2) * 2).toBeCloseTo(2.5, 6);
    expect(Math.floor(crispSeparator(3.456) * 3.456)).toBe(2);
    expect(Math.floor(crispSeparator(2) * 2)).toBe(1);
  });
});

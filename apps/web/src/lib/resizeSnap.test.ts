import { describe, expect, it } from "vite-plus/test";

import { snapWidth, usualWidth } from "./resizeSnap";

describe("resize snapping", () => {
  it("remembers the width the edge is most often left at", () => {
    expect(usualWidth([])).toBeNull();
    expect(usualWidth([300, 240, 302, 241, 298])).toBe(298);
    // A tie goes to the most recent resting place.
    expect(usualWidth([300, 240])).toBe(240);
  });

  it("clicks onto a nearby snap point and leaves other widths alone", () => {
    expect(snapWidth(292, [298, 256])).toBe(298);
    expect(snapWidth(277, [298, 256])).toBe(277);
    expect(snapWidth(262, [298, 256])).toBe(256);
  });
});

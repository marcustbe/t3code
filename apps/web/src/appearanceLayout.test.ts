import { describe, expect, it } from "vite-plus/test";

import { zoomStableSidebarPadding } from "./appearanceLayout";

describe("zoomStableSidebarPadding", () => {
  // His 2x screen: dpr = 2 × window zoom. Screen size = CSS px × dpr stays at 16 × 1.44 × 2 ≈ 46.
  it.each([
    [1.44, 46 / 2.88],
    [1.728, 46 / 3.456],
    [1.2, 46 / 2.4],
  ])("zoom %s → %s CSS px", (zoom, expected) => {
    expect(zoomStableSidebarPadding(16, zoom, 2 * zoom)).toBeCloseTo(expected, 6);
  });
});

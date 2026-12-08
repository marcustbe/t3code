import { describe, expect, it } from "vite-plus/test";

import { describeSfSymbols, withSfSymbolNames } from "./sfSymbols.ts";

describe("describeSfSymbols", () => {
  it("names a pasted SF Symbol with its aliases", () => {
    expect(describeSfSymbols("Use 􁇑 here")).toBe(
      "[SF Symbols in this message (Apple's symbol font): 􁇑 = bubble.circle.fill (U+1011D1, also named bubble.left.circle.fill)]",
    );
  });

  it("lists each symbol once and keeps unknown ones visible", () => {
    const note = describeSfSymbols("􀀀 and 􀀀 then \u{10FFFD}");
    expect(note).toContain("􀀀 = circle (U+100000");
    expect(note?.match(/= circle/g)).toHaveLength(1);
    expect(note).toContain("an SF Symbol not known to Ghost (U+10FFFD)");
  });

  it("leaves text without symbols alone", () => {
    expect(describeSfSymbols("plain text 🚀")).toBeNull();
    expect(withSfSymbolNames("plain")).toBe("plain");
    expect(withSfSymbolNames("a 􀀁")).toBe(
      "a 􀀁\n\n[SF Symbols in this message (Apple's symbol font): 􀀁 = circle.fill (U+100001, also named moonphase.full.moon.inverse, moonphase.new.moon)]",
    );
  });
});

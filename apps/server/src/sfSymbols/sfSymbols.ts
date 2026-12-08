import sfSymbolNames from "./sfSymbolNames.json" with { type: "json" };

// Codepoint (hex) → SF Symbol names, canonical first, aliases with the same glyph after it ("|").
// Matched by shape from SF Pro's glyphs and AppKit's named symbols on macOS 27 (SF Symbols 7);
// regenerate with `scripts/sf-symbol-names/` after an SF Symbols update.
const NAMES: Readonly<Record<string, string>> = sfSymbolNames;

// SF Symbols live in Unicode's plane 16 private use area, so a pasted symbol reaches the agent
// as an opaque character.
const SF_SYMBOL_CHARACTER = /[\u{100000}-\u{10FFFD}]/gu;

/**
 * A line naming each SF Symbol character in `text`, so the agent knows what a pasted symbol is;
 * null when there is none.
 */
export function describeSfSymbols(text: string): string | null {
  const described = new Map<string, string>();
  for (const [character] of text.matchAll(SF_SYMBOL_CHARACTER)) {
    if (described.has(character)) continue;
    const codepoint = character.codePointAt(0)!.toString(16).toUpperCase();
    const [name, ...aliases] = NAMES[codepoint]?.split("|") ?? [];
    described.set(
      character,
      name === undefined
        ? `${character} = an SF Symbol not known to Ghost (U+${codepoint})`
        : `${character} = ${name} (U+${codepoint}${aliases.length > 0 ? `, also named ${aliases.join(", ")}` : ""})`,
    );
  }
  if (described.size === 0) return null;
  return `[SF Symbols in this message (Apple's symbol font): ${[...described.values()].join("; ")}]`;
}

/** `text` with the SF Symbol names appended when it contains any. */
export function withSfSymbolNames(text: string): string {
  const note = describeSfSymbols(text);
  return note === null ? text : `${text}\n\n${note}`;
}

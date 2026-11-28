import { describe, expect, it } from "vite-plus/test";

import { matchLines, mergeDocText, applyEditsToSource } from "./docMerge";
import { normalizeDocMarkdown } from "./docSync";

const lines = (...values: string[]) => values.join("\n");

describe("mergeDocText", () => {
  const base = lines("# Plan", "", "Intro", "", "- one", "- two", "", "Outro");

  it("keeps non-overlapping edits from both sides", () => {
    const ours = lines(
      "# Plan",
      "",
      "Intro, edited by the user",
      "",
      "- one",
      "- two",
      "",
      "Outro",
    );
    const theirs = lines("# Plan", "", "Intro", "", "- one", "- two", "- three", "", "Outro!");
    expect(mergeDocText(base, ours, theirs)).toBe(
      lines(
        "# Plan",
        "",
        "Intro, edited by the user",
        "",
        "- one",
        "- two",
        "- three",
        "",
        "Outro!",
      ),
    );
  });

  it("keeps both sides of an overlapping edit, ours first", () => {
    const ours = lines("# Plan", "", "Intro by user", "", "- one", "- two", "", "Outro");
    const theirs = lines("# Plan", "", "Intro by agent", "", "- one", "- two", "", "Outro");
    expect(mergeDocText(base, ours, theirs)).toBe(
      lines("# Plan", "", "Intro by user", "Intro by agent", "", "- one", "- two", "", "Outro"),
    );
  });

  it("keeps the other side's edit when one side deleted the same lines", () => {
    const ours = lines("# Plan", "", "", "- one", "- two", "", "Outro");
    const theirs = lines("# Plan", "", "Intro, rewritten", "", "- one", "- two", "", "Outro");
    expect(mergeDocText(base, ours, theirs)).toContain("Intro, rewritten");
  });

  it("applies an identical change once", () => {
    const both = lines("# Plan", "", "Intro", "", "- one", "- two", "- three", "", "Outro");
    expect(mergeDocText(base, both, both)).toBe(both);
    const ours = lines("# Plan v2", "", "Intro", "", "- one", "- two", "", "Outro");
    const theirs = lines("# Plan v2", "", "Intro", "", "- one", "- two", "", "Outro", "", "PS");
    expect(mergeDocText(base, ours, theirs)).toBe(
      lines("# Plan v2", "", "Intro", "", "- one", "- two", "", "Outro", "", "PS"),
    );
  });

  it("appends both sides' additions at the end", () => {
    expect(mergeDocText("a\n", "a\nb\n", "a\nc\n")).toBe("a\nb\nc\n");
  });
});

describe("matchLines", () => {
  it("aligns the longest common subsequence", () => {
    expect([...matchLines(["a", "b", "c", "d"], ["a", "x", "c", "d", "e"])]).toEqual([0, -1, 2, 3]);
    expect([...matchLines(["x", "a", "y", "b"], ["a", "b", "z"])]).toEqual([-1, 0, -1, 1]);
  });
});

describe("applyEditsToSource", () => {
  const source = [
    "* first [[Wiki link|alias]]  ",
    "* second ^block-id",
    "",
    "Setext heading",
    "--------------",
    "",
    "Paragraph to edit.",
    "",
  ].join("\n");
  const normalized = normalizeDocMarkdown(source);

  it("returns the file untouched when nothing was edited", () => {
    expect(applyEditsToSource(source, normalized, normalized)).toBe(source);
  });

  it("rewrites only the edited lines and keeps the file's own formatting elsewhere", () => {
    const edited = normalized.replace("Paragraph to edit.", "Paragraph edited.");
    expect(applyEditsToSource(source, normalized, edited)).toBe(
      source.replace("Paragraph to edit.", "Paragraph edited."),
    );
  });
});

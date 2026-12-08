import { describe, expect, it } from "vite-plus/test";

import { ATTACHMENT_ONLY_BOOTSTRAP_PROMPT } from "./composerContextReferences.ts";
import { THREAD_MESSAGE_PREVIEW_MAX_LENGTH, threadMessagePreview } from "./threadMessagePreview.ts";

describe("threadMessagePreview", () => {
  it("collapses the message to one plain line", () => {
    expect(threadMessagePreview("Ultrathink:\n  Fix the\n\n  login bug  ")).toBe(
      "Fix the login bug",
    );
  });

  it("shows context chips as their labels, even one cut off by the storage read", () => {
    expect(
      threadMessagePreview(
        "Look at ![shot.png](t3-context://v1/image/a1) and [Plan](t3-context://v1/doc/b2)",
      ),
    ).toBe("Look at shot.png and Plan");
    expect(threadMessagePreview("Look at [Plan](t3-context://v1/do")).toBe("Look at Plan");
  });

  it("caps the line", () => {
    expect(threadMessagePreview("word ".repeat(100))?.length).toBeLessThanOrEqual(
      THREAD_MESSAGE_PREVIEW_MAX_LENGTH,
    );
  });

  it("has nothing for empty or attachment-only messages", () => {
    expect(threadMessagePreview(null)).toBeNull();
    expect(threadMessagePreview("   \n")).toBeNull();
    expect(threadMessagePreview(ATTACHMENT_ONLY_BOOTSTRAP_PROMPT)).toBeNull();
  });
});

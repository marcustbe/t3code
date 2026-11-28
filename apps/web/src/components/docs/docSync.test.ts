import type { Doc } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { DocSync, type DocSyncPorts, type DocWriteResult, normalizeDocMarkdown } from "./docSync";

function doc(contents: string, revision: string): Doc {
  return {
    id: "Plan.md",
    title: "Plan",
    revision,
    contents,
    updatedAt: "2026-11-26T00:00:00.000Z",
    byteLength: contents.length,
  } as Doc;
}

function setup(initial: Doc, options: { failReads?: number } = {}) {
  let disk = initial;
  let failReads = options.failReads ?? 0;
  const statuses: string[] = [];
  let editor = "";
  const writes: Array<{ contents: string; expectedRevision: string }> = [];
  const timers: Array<() => void> = [];
  let nextRevision = 1;
  const ports: DocSyncPorts = {
    read: async () => {
      if (failReads > 0) {
        failReads -= 1;
        return { _tag: "failed" };
      }
      return { _tag: "ok", doc: disk };
    },
    write: async (input): Promise<DocWriteResult> => {
      writes.push({ contents: input.contents, expectedRevision: input.expectedRevision });
      if (input.expectedRevision !== disk.revision) return { _tag: "conflict", current: disk };
      disk = doc(input.contents, `saved-${nextRevision++}`);
      return { _tag: "ok", summary: disk };
    },
    getMarkdown: () => editor,
    applyMarkdown: (markdown) => {
      editor = normalizeDocMarkdown(markdown);
    },
    onStatus: (status) => {
      statuses.push(status);
    },
    onSaveFailed: () => undefined,
    setTimer: (run) => {
      timers.push(run);
      return () => {
        const index = timers.indexOf(run);
        if (index !== -1) timers.splice(index, 1);
      };
    },
  };
  const sync = new DocSync(initial.id, ports);
  return {
    sync,
    writes,
    statuses,
    get disk() {
      return disk;
    },
    setDisk: (next: Doc) => {
      disk = next;
    },
    get editor() {
      return editor;
    },
    type: (markdown: string) => {
      editor = markdown;
      sync.edited();
    },
    runTimers: async () => {
      while (timers.length > 0) timers.shift()!();
      await sync.flush();
    },
  };
}

describe("DocSync", () => {
  it("never rewrites a file the user didn't edit, even when an agent changes it", async () => {
    // Agent-style formatting that the editor would normalize differently.
    const harness = setup(doc("* one\n* two\n", "r1"));
    await harness.sync.load();
    harness.setDisk(doc("* one\n* two\n* three\n", "r2"));
    harness.sync.remoteRevision("r2");
    await harness.sync.flush();
    await harness.runTimers();
    expect(harness.editor).toBe("- one\n- two\n- three\n");
    expect(harness.writes).toEqual([]);
  });

  it("merges an on-disk change into unsaved edits and saves the result", async () => {
    const harness = setup(doc("# Plan\n\nIntro\n\nOutro\n", "r1"));
    await harness.sync.load();
    harness.type("# Plan\n\nIntro by user\n\nOutro\n");
    harness.setDisk(doc("# Plan\n\nIntro\n\nOutro by agent\n", "r2"));
    harness.sync.remoteRevision("r2");
    await harness.runTimers();
    expect(harness.disk.contents).toBe("# Plan\n\nIntro by user\n\nOutro by agent\n");
    expect(harness.writes.map((write) => write.expectedRevision)).toEqual(["r2"]);
  });

  it("retries a conflicting save on the merged text", async () => {
    const harness = setup(doc("a\n\nb\n", "r1"));
    await harness.sync.load();
    harness.type("a!\n\nb\n");
    // The agent writes before our save lands, and the list hasn't told us yet.
    harness.setDisk(doc("a\n\nb\n\nc\n", "r2"));
    await harness.runTimers();
    expect(harness.disk.contents).toBe("a!\n\nb\n\nc\n");
    expect(harness.writes.map((write) => write.expectedRevision)).toEqual(["r1", "r2"]);
  });

  it("saves pending edits when disposed", async () => {
    const harness = setup(doc("a\n", "r1"));
    await harness.sync.load();
    harness.type("a b\n");
    await harness.sync.dispose();
    expect(harness.disk.contents).toBe("a b\n");
  });

  it("keeps retrying a read that fails before the connection is up, then shows the doc", async () => {
    const harness = setup(doc("# Plan\n\nBody\n", "r1"), { failReads: 2 });
    await harness.sync.load();
    // Each retry is a timer; the second one schedules only after the first read settles.
    await harness.runTimers();
    await harness.runTimers();
    expect(harness.editor).toBe("# Plan\n\nBody\n");
    expect(harness.statuses.at(-1)).toBe("ready");
    expect(harness.statuses).not.toContain("failed");
  });
});

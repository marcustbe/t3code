import { assert, describe, it } from "@effect/vitest";
import type { ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import { Provider, Story, Thread } from "../Story.ts";
import { projectionOf, type CommandBuilder } from "../ThreadCommands.ts";
import { StepFailed } from "../Report.ts";

// Ghost-only orchestration behaviour that upstream's specs don't cover.

const editHold = (threadId: ThreadId, queuedIndex: number, held: boolean): CommandBuilder => ({
  _tag: "CommandBuilder",
  label: `queued-run.edit-hold (${queuedIndex}, ${held})`,
  threadId,
  build: Effect.fn("Story.Ghost.editHold")(function* (ctx, tid) {
    const projection = yield* projectionOf(ctx.orchestrator, tid);
    const runId = projection.runs.filter((run) => run.status === "queued")[queuedIndex]?.id;
    if (runId === undefined) {
      return yield* new StepFailed({ message: `editHold: no queued run ${queuedIndex} on ${tid}` });
    }
    return {
      type: "queued-run.edit-hold" as const,
      commandId: ctx.nextCommandId("edit-hold"),
      threadId: tid,
      runId,
      held,
    };
  }),
});

describe("Spec: Ghost", () => {
  const story = Story.make({ name: "ghost" });

  it.effect("keeps the main chat's permission mode in a side chat", () => {
    const parent = Thread.ref("side-mode-parent");
    const side = Thread.ref("side-mode-side");
    return story(
      Story.when(Thread.create(parent, { runtimeMode: "full-access" })),
      Story.when(Thread.send(parent, "look around")),
      Story.turnStarts(parent, "look around"),
      Story.emit(Provider.turnCompleted(parent)),
      Story.when(Thread.fork(parent, side, { sideChat: true })),
      Story.projection(side, (p) => {
        assert.isTrue(p.thread.lineage.sideChat);
        assert.equal(p.thread.runtimeMode, "full-access");
      }),
    );
  });

  it.effect("holds the queue while a queued message is edited, until the edit is saved", () => {
    const t1 = Thread.ref("edit-hold");
    return story(
      Story.runningTurn(t1, "active"),
      Story.when(Thread.queue(t1, "first queued"), Thread.queue(t1, "second queued")),
      Story.when(editHold(t1, 0, true)),

      // The turn ends, but the message being edited neither starts nor lets the next overtake.
      Story.emit(Provider.turnCompleted(t1)),
      Story.when(Thread.resumeQueue(t1)),
      Story.projection(t1, (p) => {
        assert.deepEqual(
          p.runs.map((run) => `${run.status}${run.editHold === true ? ":editing" : ""}`),
          ["completed", "queued:editing", "queued"],
        );
      }),

      // Saving the edit releases it, and the queue carries on with the edited text.
      Story.when(Thread.editQueued(t1, 0, { text: "first queued, edited" })),
      Story.turnStarts(t1, "first queued, edited"),
      Story.emit(Provider.turnCompleted(t1)),
      Story.turnStarts(t1, "second queued"),
    );
  });

  it.effect("releases the queue when a queued-message edit is cancelled", () => {
    const t1 = Thread.ref("edit-hold-cancel");
    return story(
      Story.runningTurn(t1, "active"),
      Story.when(Thread.queue(t1, "queued")),
      Story.when(editHold(t1, 0, true)),
      Story.emit(Provider.turnCompleted(t1)),
      Story.runs(t1, ["completed", "queued"]),
      Story.when(editHold(t1, 0, false)),
      Story.turnStarts(t1, "queued"),
    );
  });
});

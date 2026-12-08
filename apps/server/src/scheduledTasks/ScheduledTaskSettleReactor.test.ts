import {
  MessageId,
  type OrchestrationV2Command,
  type OrchestrationV2DomainEvent,
  RunId,
  ScheduledTaskId,
  ThreadId,
} from "@t3tools/contracts";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ScheduledTaskService from "./ScheduledTaskService.ts";
import * as ScheduledTaskSettleReactor from "./ScheduledTaskSettleReactor.ts";
import { routineForRun } from "./ScheduledTaskSettleReactor.ts";

it("matches a run to the routine that sent it, preferring the longest id", () => {
  const tasks = [
    { id: ScheduledTaskId.make("daily"), settleWhenDone: true },
    { id: ScheduledTaskId.make("daily:news"), settleWhenDone: false },
  ];
  const run = (id: string) => ({ userMessageId: MessageId.make(id) });

  assert.equal(
    routineForRun(run("scheduled-task-message:daily:1700:schedule"), tasks)?.id,
    "daily",
  );
  assert.equal(
    routineForRun(run("scheduled-task-message:daily:news:1700:schedule"), tasks)?.id,
    "daily:news",
  );
  assert.equal(routineForRun(run("scheduled-task-message:weekly:1700:schedule"), tasks), null);
  assert.equal(routineForRun(run("message:daily:1700"), tasks), null);
});

it.effect("settles only completed runs of snoozed routines", () =>
  Effect.gen(function* () {
    const runEvent = (thread: string, messageId: string, status: string) =>
      ({
        type: "run.updated",
        threadId: ThreadId.make(thread),
        payload: {
          id: RunId.make(`run:${thread}`),
          threadId: ThreadId.make(thread),
          userMessageId: MessageId.make(messageId),
          status,
        },
      }) as unknown as OrchestrationV2DomainEvent;
    const events = [
      runEvent("snoozed", "scheduled-task-message:quiet:1:schedule", "completed"),
      runEvent("loud", "scheduled-task-message:loud:1:schedule", "completed"),
      runEvent("failed", "scheduled-task-message:quiet:2:schedule", "failed"),
      runEvent("user", "message:1", "completed"),
      runEvent("snoozed-again", "scheduled-task-message:quiet:3:manual", "completed"),
    ];
    const dispatched = yield* Queue.unbounded<OrchestrationV2Command>();

    yield* ScheduledTaskSettleReactor.make.pipe(
      Effect.flatMap((reactor) => reactor.start()),
      Effect.provideService(Orchestrator.OrchestratorV2, {
        streamDomainEvents: Stream.fromIterable(events),
        dispatch: (command: OrchestrationV2Command) =>
          Queue.offer(dispatched, command).pipe(Effect.as({ sequence: 1 })),
      } as unknown as Orchestrator.OrchestratorV2["Service"]),
      Effect.provideService(ScheduledTaskService.ScheduledTaskService, {
        list: () =>
          Effect.succeed({
            tasks: [
              { id: ScheduledTaskId.make("quiet"), settleWhenDone: true },
              { id: ScheduledTaskId.make("loud") },
            ],
          }),
      } as unknown as ScheduledTaskService.ScheduledTaskService["Service"]),
    );

    const first = yield* Queue.take(dispatched);
    const second = yield* Queue.take(dispatched);
    assert.deepEqual(
      [first, second].map((command) =>
        command.type === "thread.settle"
          ? `${command.threadId} ${command.expectedLatestRunId}`
          : command.type,
      ),
      ["snoozed run:snoozed", "snoozed-again run:snoozed-again"],
    );
  }).pipe(Effect.scoped),
);

it.effect("retries a settle held by background work once that work ends", () =>
  Effect.gen(function* () {
    const completed = (thread: string, run: string) =>
      ({
        type: "run.updated",
        threadId: ThreadId.make(thread),
        payload: {
          id: RunId.make(run),
          threadId: ThreadId.make(thread),
          userMessageId: MessageId.make(`scheduled-task-message:quiet:${run}:schedule`),
          status: "completed",
        },
      }) as unknown as OrchestrationV2DomainEvent;
    const workEnded = (thread: string) =>
      ({
        type: "provider-thread.updated",
        threadId: ThreadId.make(thread),
        payload: { pendingBackgroundTasks: [] },
      }) as unknown as OrchestrationV2DomainEvent;
    const userRun = (thread: string) =>
      ({
        type: "run.updated",
        threadId: ThreadId.make(thread),
        payload: {
          id: RunId.make(`${thread}:user`),
          threadId: ThreadId.make(thread),
          userMessageId: MessageId.make("message:1"),
          status: "running",
        },
      }) as unknown as OrchestrationV2DomainEvent;
    const events = [
      // Held: background agents still running when the run completed.
      completed("busy", "busy:1"),
      // The duplicate completion retries with a fresh command id (still held).
      completed("busy", "busy:1"),
      workEnded("busy"),
      // Held, then the user writes in it: no more retries for that run.
      completed("taken", "taken:1"),
      userRun("taken"),
      workEnded("taken"),
      // Settled threads stop retrying.
      workEnded("busy"),
      // Marks the end: events run in order, so its dispatch follows every one above.
      completed("end", "end:1"),
    ];
    const attempts = yield* Queue.unbounded<string>();
    const settled = new Set<string>();

    yield* ScheduledTaskSettleReactor.make.pipe(
      Effect.flatMap((reactor) => reactor.start()),
      Effect.provideService(Orchestrator.OrchestratorV2, {
        streamDomainEvents: Stream.fromIterable(events),
        dispatch: (command: OrchestrationV2Command) =>
          Effect.suspend(() => {
            Queue.offerUnsafe(attempts, command.commandId);
            // Background work ends with the provider-thread update: only then may it settle.
            const allowed =
              command.type === "thread.settle" && command.commandId.endsWith(":retry:2");
            if (allowed) settled.add(command.threadId);
            return allowed
              ? Effect.succeed({ sequence: 1 })
              : Effect.fail(
                  new Orchestrator.OrchestratorDispatchError({
                    commandId: command.commandId,
                    commandType: command.type,
                    cause: "still running background agents or commands",
                  }),
                );
          }),
      } as unknown as Orchestrator.OrchestratorV2["Service"]),
      Effect.provideService(ScheduledTaskService.ScheduledTaskService, {
        list: () =>
          Effect.succeed({ tasks: [{ id: ScheduledTaskId.make("quiet"), settleWhenDone: true }] }),
      } as unknown as ScheduledTaskService.ScheduledTaskService["Service"]),
    );
    const seen: Array<string> = [];
    for (let index = 0; index < 5; index++) seen.push(yield* Queue.take(attempts));

    assert.deepEqual(seen, [
      "server:routine-settle:busy:busy:1",
      "server:routine-settle:busy:busy:1:retry:1",
      "server:routine-settle:busy:busy:1:retry:2",
      "server:routine-settle:taken:taken:1",
      "server:routine-settle:end:end:1",
    ]);
    assert.deepEqual([...settled], ["busy"]);
  }).pipe(Effect.scoped),
);

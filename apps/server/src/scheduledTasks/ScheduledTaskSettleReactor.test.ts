import {
  MessageId,
  type OrchestrationV2Command,
  type OrchestrationV2DomainEvent,
  RunId,
  ScheduledTaskId,
  ThreadId,
} from "@t3tools/contracts";
import { assert, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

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
        listActiveThreads: () => Effect.succeed([]),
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

const at = (seconds: number) => DateTime.makeUnsafe(seconds * 1000);

const runUpdated = (
  thread: string,
  run: {
    readonly id: string;
    readonly messageId: string;
    readonly status: string;
    readonly startedAt?: number;
    readonly workStartedAt?: number;
  },
) =>
  ({
    type: "run.updated",
    threadId: ThreadId.make(thread),
    payload: {
      id: RunId.make(run.id),
      threadId: ThreadId.make(thread),
      userMessageId: MessageId.make(run.messageId),
      status: run.status,
      startedAt: run.startedAt === undefined ? null : at(run.startedAt),
      ...(run.workStartedAt === undefined ? {} : { workStartedAt: at(run.workStartedAt) }),
    },
  }) as unknown as OrchestrationV2DomainEvent;

const workEnded = (thread: string) =>
  ({
    type: "provider-thread.updated",
    threadId: ThreadId.make(thread),
    payload: { pendingBackgroundTasks: [] },
  }) as unknown as OrchestrationV2DomainEvent;

/** Runs the reactor on events fed one at a time; `allow` decides which settles succeed. */
const startReactor = (input: {
  readonly allow: (commandId: string) => boolean;
  readonly runs?: ReadonlyArray<unknown>;
  readonly threads?: ReadonlyArray<unknown>;
}) =>
  Effect.gen(function* () {
    const events = yield* Queue.unbounded<OrchestrationV2DomainEvent>();
    const attempts = yield* Queue.unbounded<string>();
    const settled = new Set<string>();
    yield* ScheduledTaskSettleReactor.make.pipe(
      Effect.flatMap((reactor) => reactor.start()),
      Effect.provideService(Orchestrator.OrchestratorV2, {
        streamDomainEvents: Stream.fromQueue(events),
        dispatch: (command: OrchestrationV2Command) =>
          Effect.suspend(() => {
            Queue.offerUnsafe(attempts, command.commandId);
            const allowed = command.type === "thread.settle" && input.allow(command.commandId);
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
        getThreadRecords: () => Effect.succeed({ runs: input.runs ?? [] }),
        listActiveThreads: () => Effect.succeed(input.threads ?? []),
      } as unknown as Orchestrator.OrchestratorV2["Service"]),
      Effect.provideService(ScheduledTaskService.ScheduledTaskService, {
        list: () =>
          Effect.succeed({
            tasks: [
              {
                id: ScheduledTaskId.make("quiet"),
                settleWhenDone: true,
                projectId: "project",
              },
            ],
          }),
      } as unknown as ScheduledTaskService.ScheduledTaskService["Service"]),
    );
    const feed = (...items: ReadonlyArray<OrchestrationV2DomainEvent>) =>
      Effect.forEach(items, (item) => Queue.offer(events, item), { discard: true }).pipe(
        Effect.andThen(Effect.yieldNow),
        Effect.andThen(Effect.yieldNow),
      );
    const take = (count: number) =>
      Effect.forEach(Array.from({ length: count }), () => Queue.take(attempts));
    const pending = Queue.size(attempts);
    return { feed, take, pending, settled };
  });

it.effect("retries a settle held by background work once that work ends, at most every 2s", () =>
  Effect.gen(function* () {
    const reactor = yield* startReactor({ allow: (id) => id.endsWith(":retry:2") });
    const completed = (thread: string, run: string) =>
      runUpdated(thread, {
        id: run,
        messageId: `scheduled-task-message:quiet:${run}:schedule`,
        status: "completed",
        startedAt: 10,
      });

    // Held: background agents still running when the run completed.
    yield* reactor.feed(completed("busy", "busy:1"));
    assert.deepEqual(yield* reactor.take(1), ["server:routine-settle:busy:busy:1"]);
    // A burst of signals within 2 seconds: one retry, once the interval has passed.
    yield* reactor.feed(workEnded("busy"), workEnded("busy"), workEnded("busy"));
    assert.equal(yield* reactor.pending, 0);
    yield* TestClock.adjust("2 seconds");
    assert.deepEqual(yield* reactor.take(1), ["server:routine-settle:busy:busy:1:retry:1"]);
    yield* TestClock.adjust("3 seconds");
    yield* reactor.feed(workEnded("busy"));
    assert.deepEqual(yield* reactor.take(1), ["server:routine-settle:busy:busy:1:retry:2"]);
    assert.deepEqual([...reactor.settled], ["busy"]);
    // Settled threads stop retrying.
    yield* TestClock.adjust("3 seconds");
    yield* reactor.feed(workEnded("busy"));

    // Held, then the user writes in it: no more retries for that run.
    yield* reactor.feed(completed("taken", "taken:1"));
    assert.deepEqual(yield* reactor.take(1), ["server:routine-settle:taken:taken:1"]);
    yield* reactor.feed(
      runUpdated("taken", { id: "taken:user", messageId: "message:1", status: "running" }),
    );
    yield* TestClock.adjust("3 seconds");
    yield* reactor.feed(workEnded("taken"));
    assert.equal(yield* reactor.pending, 0);
  }).pipe(Effect.scoped),
);

it.effect("settles the wake run that finishes a snoozed routine's background command", () =>
  Effect.gen(function* () {
    const routine = {
      id: "argus:1",
      messageId: "scheduled-task-message:quiet:1700:scheduled",
      startedAt: 100,
    };
    const wake = {
      id: "argus:2",
      messageId: "message:thread:argus:ordinal:1:abc",
      startedAt: 520,
      workStartedAt: 100,
    };
    const reactor = yield* startReactor({ allow: (id) => id.includes("argus:2") });

    // The routine run completes while `npm run daily` still runs: the settle is held.
    yield* reactor.feed(runUpdated("argus", { ...routine, status: "completed" }));
    assert.deepEqual(yield* reactor.take(1), ["server:routine-settle:argus:argus:1"]);
    // The command finishes and wakes the chat: the wake carries the routine's start.
    yield* TestClock.adjust("7 minutes");
    yield* reactor.feed(
      runUpdated("argus", { ...wake, status: "running" }),
      workEnded("argus"),
      runUpdated("argus", { ...wake, status: "completed" }),
    );
    assert.deepEqual(yield* reactor.take(1), ["server:routine-settle:argus:argus:2"]);
    assert.deepEqual([...reactor.settled], ["argus"]);
  }).pipe(Effect.scoped),
);

it.effect("finds a wake's routine in the thread's runs when nothing was held", () =>
  Effect.gen(function* () {
    const runs = [
      {
        id: RunId.make("argus:1"),
        threadId: ThreadId.make("argus"),
        ordinal: 1,
        userMessageId: MessageId.make("scheduled-task-message:quiet:1700:scheduled"),
        status: "completed",
        startedAt: at(100),
      },
      {
        id: RunId.make("argus:2"),
        threadId: ThreadId.make("argus"),
        ordinal: 2,
        userMessageId: MessageId.make("message:thread:argus:ordinal:1:abc"),
        status: "completed",
        startedAt: at(520),
        workStartedAt: at(100),
      },
    ];
    const reactor = yield* startReactor({ allow: () => true, runs });
    yield* reactor.feed(
      runUpdated("argus", {
        id: "argus:2",
        messageId: "message:thread:argus:ordinal:1:abc",
        status: "completed",
        startedAt: 520,
        workStartedAt: 100,
      }),
      // A wake of the user's own work is left alone.
      runUpdated("argus", {
        id: "argus:3",
        messageId: "message:thread:argus:ordinal:2:def",
        status: "completed",
        startedAt: 900,
        workStartedAt: 800,
      }),
    );
    assert.deepEqual(yield* reactor.take(1), ["server:routine-settle:argus:argus:2"]);
    assert.equal(yield* reactor.pending, 0);
  }).pipe(Effect.scoped),
);

it.effect("settles on start a snoozed routine chat whose latest run completed", () =>
  Effect.gen(function* () {
    const runs = [
      {
        id: RunId.make("argus:1"),
        threadId: ThreadId.make("argus"),
        ordinal: 1,
        userMessageId: MessageId.make("scheduled-task-message:quiet:1700:scheduled"),
        status: "completed",
        startedAt: at(100),
      },
      {
        id: RunId.make("argus:2"),
        threadId: ThreadId.make("argus"),
        ordinal: 2,
        userMessageId: MessageId.make("message:thread:argus:ordinal:1:abc"),
        status: "completed",
        startedAt: at(520),
        workStartedAt: at(100),
      },
    ];
    const reactor = yield* startReactor({
      allow: () => true,
      runs,
      threads: [
        { id: ThreadId.make("argus"), settledOverride: null, settledAt: null },
        // Moved back to Done by the user: left alone.
        { id: ThreadId.make("kept"), settledOverride: "active", settledAt: null },
      ],
    });
    assert.deepEqual(yield* reactor.take(1), ["server:routine-settle:argus:argus:2"]);
    assert.deepEqual([...reactor.settled], ["argus"]);
  }).pipe(Effect.scoped),
);

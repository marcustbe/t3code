import {
  backgroundWorkHoldsCompletion,
  turnItemUpdateCanEndBackgroundWork,
} from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import {
  CommandId,
  isOrchestrationV2WorkActive,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2Run,
  type ProjectId,
  type ScheduledTask,
  type ThreadId,
} from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import { forkParked } from "../serverActivation.ts";
import * as ScheduledTaskService from "./ScheduledTaskService.ts";

/** Matches the message id ScheduledTaskService gives each run: `scheduled-task-message:<task id>:…`. */
const ROUTINE_MESSAGE_PREFIX = "scheduled-task-message:";

/**
 * The routine whose run this is. Task ids may contain colons, so the longest
 * id that prefixes the message id wins.
 */
export function routineForRun(
  run: Pick<OrchestrationV2Run, "userMessageId">,
  tasks: ReadonlyArray<Pick<ScheduledTask, "id" | "settleWhenDone">>,
): Pick<ScheduledTask, "id" | "settleWhenDone"> | null {
  if (!run.userMessageId.startsWith(ROUTINE_MESSAGE_PREFIX)) return null;
  const rest = run.userMessageId.slice(ROUTINE_MESSAGE_PREFIX.length);
  let match: Pick<ScheduledTask, "id" | "settleWhenDone"> | null = null;
  for (const task of tasks) {
    if (!rest.startsWith(`${task.id}:`)) continue;
    if (match === null || task.id.length > match.id.length) match = task;
  }
  return match;
}

/** How long a settle held by background work keeps being retried. */
const SETTLE_RETRY_WINDOW_MS = 6 * 60 * 60 * 1000;
/** Background-work signals can arrive in bursts; a held settle retries at most this often. */
const MIN_RETRY_INTERVAL_MS = 2_000;

type RoutineRun = Pick<
  OrchestrationV2Run,
  "id" | "threadId" | "userMessageId" | "status" | "startedAt" | "workStartedAt"
>;

const epochMillis = (value: DateTime.Utc | null | undefined) =>
  value === null || value === undefined ? null : DateTime.toEpochMillis(value);

/**
 * When the work a run belongs to began: a wake after background work or subagents carries
 * the start of the run that launched them, so every run in that chain shares it.
 */
const chainStartOf = (run: Pick<OrchestrationV2Run, "startedAt" | "workStartedAt">) =>
  epochMillis(run.workStartedAt) ?? epochMillis(run.startedAt);

/**
 * The run that began a wake's chain of work: the one whose start the wake carries. A message
 * from the user in between starts its own chain, so later wakes point at it instead.
 */
export function chainRootRun<R extends Pick<OrchestrationV2Run, "startedAt" | "workStartedAt">>(
  run: R,
  runs: ReadonlyArray<R>,
): R | null {
  const workStartedAt = epochMillis(run.workStartedAt);
  if (workStartedAt === null) return run;
  return (
    runs.find(
      (candidate) =>
        candidate.workStartedAt === undefined && epochMillis(candidate.startedAt) === workStartedAt,
    ) ?? null
  );
}

/**
 * Whether this event can be the end of background work on its thread (the same
 * signals the auto-settle sweep waits on), so a held settle is worth retrying.
 */
function eventCanEndBackgroundWork(event: OrchestrationV2DomainEvent): boolean {
  switch (event.type) {
    case "provider-session.detached":
    case "run.background-work-cancelled":
      return true;
    case "subagent.updated":
      return !isOrchestrationV2WorkActive(event.payload.status);
    case "provider-thread.updated":
      return !backgroundWorkHoldsCompletion(event.payload.pendingBackgroundTasks ?? []);
    case "turn-item.updated":
      return turnItemUpdateCanEndBackgroundWork(event.payload);
    case "provider-session.updated":
      return event.payload.status !== "starting" && event.payload.status !== "running";
    default:
      return false;
  }
}

/** A snoozed routine's chain of work whose settle was refused, or that is still running. */
interface Held {
  /** The chain's latest run; only a completed one is settled. */
  readonly run: RoutineRun;
  /** Epoch millis the chain began, which its wake runs carry as `workStartedAt`. */
  readonly chainStart: number | null;
  /** Settles tried for `run`; each retry is a new command id. */
  readonly attempt: number;
  /** When the first settle was refused. */
  readonly since: number;
  readonly lastAttemptAt: number;
  retryScheduled: boolean;
}

/**
 * Ghost: a snoozed routine (`settleWhenDone`) settles its chat when a run completes, so it
 * lands in Settled, not Done. That includes the runs that wake it when its background
 * commands or subagents finish. Failed or stopped runs stay in Done. A settle refused while
 * background work winds down is retried when that work ends, for up to 6 hours.
 */
export const make = Effect.gen(function* () {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const scheduledTasks = yield* ScheduledTaskService.ScheduledTaskService;
  // Snoozed routine chains, by thread. Events run one at a time.
  const held = new Map<ThreadId, Held>();
  // Delayed retries come back through the event loop, so they too run one at a time.
  const retryRequests = yield* Queue.unbounded<ThreadId>();

  const dispatchSettle = Effect.fn("ScheduledTaskSettleReactor.dispatchSettle")(function* (
    run: RoutineRun,
    chainStart: number | null,
    previous: Held | undefined,
  ) {
    const now = yield* Clock.currentTimeMillis;
    const attempt = previous?.run.id === run.id ? previous.attempt : 0;
    return yield* orchestrator
      .dispatch({
        type: "thread.settle",
        // One settle per completed run (and retry), even across duplicate events.
        commandId: CommandId.make(
          `server:routine-settle:${run.threadId}:${run.id}${attempt === 0 ? "" : `:retry:${attempt}`}`,
        ),
        threadId: run.threadId,
        expectedLatestRunId: run.id,
      })
      .pipe(
        Effect.tap(() => Effect.sync(() => held.delete(run.threadId))),
        Effect.catch((cause) =>
          Effect.gen(function* () {
            held.set(run.threadId, {
              run,
              chainStart,
              attempt: attempt + 1,
              since: previous?.since ?? now,
              lastAttemptAt: now,
              retryScheduled: false,
            });
            yield* Effect.logInfo("snoozed routine settle held", {
              threadId: run.threadId,
              attempt,
              cause,
            });
          }),
        ),
      );
  });

  /** Retries a held settle, at most once per interval, until its window closes. */
  const retryHeld = Effect.fnUntraced(function* (threadId: ThreadId, scope: Scope.Scope) {
    const entry = held.get(threadId);
    if (entry === undefined || entry.run.status !== "completed") return;
    const now = yield* Clock.currentTimeMillis;
    if (now - entry.since > SETTLE_RETRY_WINDOW_MS) {
      held.delete(threadId);
      yield* Effect.logInfo("snoozed routine settle given up", { threadId });
      return;
    }
    const wait = entry.lastAttemptAt + MIN_RETRY_INTERVAL_MS - now;
    if (wait > 0) {
      // The last signal of a burst must still get its retry.
      if (!entry.retryScheduled) {
        entry.retryScheduled = true;
        yield* Effect.sleep(wait).pipe(
          Effect.andThen(Queue.offer(retryRequests, threadId)),
          Effect.forkIn(scope),
        );
      }
      return;
    }
    yield* dispatchSettle(entry.run, entry.chainStart, entry);
  });

  const snoozedRoutine = (
    run: Pick<OrchestrationV2Run, "userMessageId">,
    tasks: ReadonlyArray<Pick<ScheduledTask, "id" | "settleWhenDone">>,
  ) => routineForRun(run, tasks)?.settleWhenDone === true;

  /** A completed run nothing held: settle it if it is a snoozed routine's, or a wake of one. */
  const settleIfSnoozed = Effect.fn("ScheduledTaskSettleReactor.settleIfSnoozed")(
    function* (run: RoutineRun) {
      if (run.userMessageId.startsWith(ROUTINE_MESSAGE_PREFIX)) {
        const { tasks } = yield* scheduledTasks.list();
        if (!snoozedRoutine(run, tasks)) return;
        return yield* dispatchSettle(run, chainStartOf(run), undefined);
      }
      if (run.workStartedAt === undefined) return;
      const { runs } = yield* orchestrator.getThreadRecords(run.threadId, ["runs"]);
      const root = chainRootRun(run, runs);
      if (root === null || !root.userMessageId.startsWith(ROUTINE_MESSAGE_PREFIX)) return;
      const { tasks } = yield* scheduledTasks.list();
      if (!snoozedRoutine(root, tasks)) return;
      yield* dispatchSettle(run, chainStartOf(run), undefined);
    },
    (effect, run) =>
      effect.pipe(
        Effect.catch((cause) =>
          Effect.logInfo("snoozed routine settle skipped", { threadId: run.threadId, cause }),
        ),
      ),
  );

  const processRun = (run: RoutineRun, scope: Scope.Scope): Effect.Effect<void> => {
    const entry = held.get(run.threadId);
    const sameChain =
      entry !== undefined &&
      (entry.run.id === run.id ||
        (run.workStartedAt !== undefined &&
          entry.chainStart !== null &&
          epochMillis(run.workStartedAt) === entry.chainStart));
    if (entry !== undefined && !sameChain) {
      // A newer run (the user's own message, say) takes the chat back; stop waiting.
      held.delete(run.threadId);
    }
    if (run.status !== "completed") {
      // A wake of the routine's work (its background command finished) carries the chain on.
      if (entry !== undefined && sameChain && entry.run.id !== run.id) {
        held.set(run.threadId, { ...entry, run, attempt: 0, retryScheduled: false });
      }
      return Effect.void;
    }
    if (entry !== undefined && sameChain) {
      if (entry.run.id === run.id) {
        held.set(run.threadId, { ...entry, run });
        return retryHeld(run.threadId, scope);
      }
      return dispatchSettle(run, entry.chainStart, undefined);
    }
    return settleIfSnoozed(run);
  };

  const processEvent = (event: OrchestrationV2DomainEvent, scope: Scope.Scope) => {
    if (event.type === "run.updated") return processRun(event.payload, scope);
    if (
      event.type === "thread.settled" ||
      event.type === "thread.archived" ||
      event.type === "thread.deleted"
    ) {
      held.delete(event.threadId);
      return Effect.void;
    }
    return held.has(event.threadId) && eventCanEndBackgroundWork(event)
      ? retryHeld(event.threadId, scope)
      : Effect.void;
  };

  /**
   * After a restart nothing replays: settle chats left unsettled whose latest run completed
   * a snoozed routine's work. A chat the user moved back to Done keeps its override.
   */
  const sweep = Effect.fn("ScheduledTaskSettleReactor.sweep")(function* () {
    const { tasks } = yield* scheduledTasks.list();
    const projectIds = new Set<ProjectId>(
      tasks.filter((task) => task.settleWhenDone === true).map((task) => task.projectId),
    );
    for (const projectId of projectIds) {
      const threads = yield* orchestrator.listActiveThreads(projectId);
      for (const thread of threads) {
        if (thread.settledOverride !== null || thread.settledAt !== null) continue;
        if (held.has(thread.id)) continue;
        const { runs } = yield* orchestrator.getThreadRecords(thread.id, ["runs"]);
        const latest = runs.reduce<(typeof runs)[number] | undefined>(
          (newest, run) => (newest === undefined || run.ordinal > newest.ordinal ? run : newest),
          undefined,
        );
        if (latest === undefined || latest.status !== "completed") continue;
        const root = chainRootRun(latest, runs);
        if (root === null || !snoozedRoutine(root, tasks)) continue;
        yield* dispatchSettle(latest, chainStartOf(latest), undefined);
      }
    }
  });

  const start = Effect.fn("ScheduledTaskSettleReactor.start")(function* () {
    const scope = yield* Effect.scope;
    yield* forkParked(
      Stream.merge(
        orchestrator.streamDomainEvents.pipe(
          Stream.map((event) => ({ kind: "event" as const, event })),
        ),
        Stream.fromQueue(retryRequests).pipe(
          Stream.map((threadId) => ({ kind: "retry" as const, threadId })),
        ),
      ).pipe(
        Stream.runForEach((item) => {
          if (item.kind === "event") return processEvent(item.event, scope);
          const entry = held.get(item.threadId);
          if (entry !== undefined) entry.retryScheduled = false;
          return retryHeld(item.threadId, scope);
        }),
        Effect.catchCause((cause) =>
          Effect.logWarning("Snoozed routine settle stream failed", { cause }),
        ),
      ),
    );
    yield* forkParked(
      sweep().pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("Snoozed routine settle sweep failed", { cause }),
        ),
      ),
    );
  });
  return { start };
});

import {
  ThreadSideQuestionError,
  type ThreadSideQuestionInput,
  type ThreadSideQuestionResult,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import * as ProviderSessionManager from "../orchestration-v2/ProviderSessionManager.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";

/** Asks the thread's live agent beside its turn; a stopped session is reported, never started. */
export class ThreadSideQuestions extends Context.Service<
  ThreadSideQuestions,
  {
    readonly ask: (
      input: ThreadSideQuestionInput,
    ) => Effect.Effect<ThreadSideQuestionResult, ThreadSideQuestionError>;
  }
>()("t3/sideQuestions/ThreadSideQuestions") {}

const make = Effect.gen(function* () {
  const threadManagement = yield* ThreadManagementService.ThreadManagementService;
  const providerSessions = yield* ProviderSessionManager.ProviderSessionManagerV2;

  const fail = (
    threadId: ThreadSideQuestionInput["threadId"],
    reason: ThreadSideQuestionError["reason"],
    cause?: unknown,
  ) => new ThreadSideQuestionError({ threadId, reason, ...(cause === undefined ? {} : { cause }) });

  const ask = Effect.fn("ThreadSideQuestions.ask")(function* (input: ThreadSideQuestionInput) {
    const records = yield* threadManagement
      .getThreadRecords(input.threadId, ["providerThreads"])
      .pipe(Effect.mapError((cause) => fail(input.threadId, "request-failed", cause)));
    const activeId = records.thread.activeProviderThreadId;
    const providerThread = records.providerThreads.find((candidate) => candidate.id === activeId);
    if (providerThread?.providerSessionId == null) {
      return yield* fail(input.threadId, "session-stopped");
    }
    const runtime = Option.getOrUndefined(
      yield* providerSessions
        .get(providerThread.providerSessionId)
        .pipe(Effect.mapError((cause) => fail(input.threadId, "request-failed", cause))),
    );
    if (runtime === undefined) return yield* fail(input.threadId, "session-stopped");
    if (runtime.sideQuestion === undefined) {
      return yield* fail(input.threadId, "provider-unsupported");
    }
    return yield* runtime
      .sideQuestion({ providerThread, question: input.question, history: input.history })
      .pipe(
        Effect.mapError((cause) =>
          fail(
            input.threadId,
            cause._tag === "ProviderAdapterSessionStoppedError"
              ? "session-stopped"
              : "request-failed",
            cause,
          ),
        ),
      );
  });

  return ThreadSideQuestions.of({ ask });
});

export const layer = Layer.effect(ThreadSideQuestions, make);

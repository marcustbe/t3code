import * as Schema from "effect/Schema";

import { ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const ThreadSideQuestionExchange = Schema.Struct({
  question: Schema.String,
  response: Schema.String,
});
export type ThreadSideQuestionExchange = typeof ThreadSideQuestionExchange.Type;

/** A question the thread's live agent answers beside its running turn, never in the conversation. */
export const ThreadSideQuestionInput = Schema.Struct({
  threadId: ThreadId,
  question: TrimmedNonEmptyString,
  history: Schema.Array(ThreadSideQuestionExchange),
});
export type ThreadSideQuestionInput = typeof ThreadSideQuestionInput.Type;

export const ThreadSideQuestionResult = Schema.Struct({
  response: Schema.NullOr(Schema.String),
  unfinished: Schema.optional(Schema.Boolean),
});
export type ThreadSideQuestionResult = typeof ThreadSideQuestionResult.Type;

export const ThreadSideQuestionErrorReason = Schema.Literals([
  "provider-unsupported",
  "session-stopped",
  "request-failed",
]);
export type ThreadSideQuestionErrorReason = typeof ThreadSideQuestionErrorReason.Type;

export class ThreadSideQuestionError extends Schema.TaggedError<ThreadSideQuestionError>()(
  "ThreadSideQuestionError",
  {
    threadId: ThreadId,
    reason: ThreadSideQuestionErrorReason,
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    switch (this.reason) {
      case "provider-unsupported":
        return "This thread's agent cannot answer side questions.";
      case "session-stopped":
        return "The thread's agent is not running.";
      case "request-failed":
        return "The side question failed.";
    }
  }
}

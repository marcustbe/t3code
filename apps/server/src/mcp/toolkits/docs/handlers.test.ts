import { expect, it } from "@effect/vitest";
import { DocsError, EnvironmentId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import { DocsService } from "../../../docs/DocsService.ts";
import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { liveThreadShell } from "../../McpToolAccess.testkit.ts";
import * as DocsHandlers from "./handlers.ts";
import { DocsToolkit } from "./tools.ts";

const environmentId = EnvironmentId.make("environment:docs");
const threadId = ThreadId.make("thread:docs");
const docsDir = "/home/user/.t3/userdata/docs";

const scope = (thread: boolean): McpInvocationContext.McpInvocationScope => ({
  environmentId,
  requestNamespace: "provider:docs",
  thread: thread
    ? {
        threadId,
        providerSessionId: "provider:docs",
        providerInstanceId: ProviderInstanceId.make("codex"),
      }
    : undefined,
  client: thread
    ? undefined
    : { sessionId: "client:docs", label: "Outside client", access: "auto" },
  capabilities: new Set(),
  issuedAt: 0,
});

const callOpen = (invocation: McpInvocationContext.McpInvocationScope, path: string) => {
  const opened: Array<{ readonly path: string; readonly threadId?: ThreadId | undefined }> = [];
  return Effect.gen(function* () {
    const toolkit = yield* DocsToolkit;
    const result = yield* toolkit.handle("docs_open", { path }).pipe(
      Stream.unwrap,
      Stream.runCollect,
      Effect.map((parts) => parts.at(-1)?.result),
    );
    return { result, opened };
  }).pipe(
    Effect.provide(
      McpToolAccess.HandlersLayer.layer(DocsHandlers.layer).pipe(
        Layer.provideMerge(
          Layer.mergeAll(
            Layer.succeed(McpInvocationContext.McpInvocationContext, invocation),
            Layer.mock(ThreadManagement.ThreadManagementService)({
              getThreadShell: () => Effect.succeed(liveThreadShell(threadId)),
            }),
            Layer.mock(DocsService)({
              docsDir,
              requestOpen: (input) => {
                opened.push(input);
                return input.path === "Missing.md"
                  ? Effect.fail(
                      new DocsError({
                        failure: "not_found",
                        message: `"Missing.md" does not exist. Write it in ${docsDir} first.`,
                      }),
                    )
                  : Effect.succeed({ id: input.path, path: `${docsDir}/${input.path}`, docsDir });
              },
            }),
          ),
        ),
      ),
    ),
  );
};

it.effect("opens the doc beside the calling thread and reports where docs live", () =>
  Effect.gen(function* () {
    const { result, opened } = yield* callOpen(scope(true), "Plan.md");
    expect(result).toEqual({ id: "Plan.md", path: `${docsDir}/Plan.md`, docsDir });
    expect(opened).toEqual([{ path: "Plan.md", threadId }]);

    const missing = yield* callOpen(scope(true), "Missing.md");
    expect(missing.result).toMatchObject({
      code: "invalid_request",
      message: `"Missing.md" does not exist. Write it in ${docsDir} first.`,
    });

    const outside = yield* callOpen(scope(false), "Plan.md");
    expect(outside.result).toMatchObject({ code: "thread_credential_required" });
    expect(outside.opened).toEqual([]);
  }),
);

import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import * as DocsService from "../../../docs/DocsService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { DocsToolkit } from "./tools.ts";

export const layer = McpToolAccess.toLayer(DocsToolkit, {
  docs_open: McpToolAccess.readsAsCaller(({ path }) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const { thread } = yield* McpInvocationContext.requireThreadScope(scope, "docs_open");
      const docs = yield* DocsService.DocsService;
      return yield* docs.requestOpen({ path, threadId: thread.threadId }).pipe(
        Effect.mapError(
          (error) =>
            new OrchestratorMcpFailure({
              code:
                error.failure === "operation_failed" ? "orchestration_error" : "invalid_request",
              message: error.message,
            }),
        ),
      );
    }),
  ),
});

import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as DocsService from "../../../docs/DocsService.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

// Shows the doc beside the caller's own thread only, so read-only sandboxes and plan mode may use it.
const DocsOpenTool = Tool.make("docs_open", {
  description:
    "Show a Ghost doc beside this chat. Ghost docs are Markdown files in the docs folder (default `~/.t3/userdata/docs`; the result gives the real path). Write or edit the .md file there with your own file tools first, then call this. The user may be editing the same doc: re-read it right before each edit and edit in place rather than rewriting the whole file.",
  parameters: Schema.Struct({
    path: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(4096)).annotate({
      description:
        "Doc path relative to the docs folder, e.g. `Plan.md`, or an absolute path inside it.",
    }),
  }),
  success: Schema.Struct({
    id: Schema.String,
    path: Schema.String,
    docsDir: Schema.String,
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    DocsService.DocsService,
  ],
})
  .annotate(Tool.Title, "Open Ghost doc")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const DocsToolkit = Toolkit.make(DocsOpenTool);

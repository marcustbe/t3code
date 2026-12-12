import type { ProviderMcpSignInNeeded, ProviderThreadId, ThreadId } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

/**
 * The agents' MCP servers that need a sign-in, shown in Settings instead of in
 * every chat. Kept in memory: each new agent session reports them again.
 */
export class McpSignInsNeeded extends Context.Service<
  McpSignInsNeeded,
  {
    readonly report: (input: {
      readonly driver: string;
      readonly server: string;
      readonly threadId: ThreadId;
      readonly providerThreadId: ProviderThreadId;
    }) => Effect.Effect<void>;
    /** Drops the server for `driver`, or for every agent when none is given. */
    readonly resolve: (server: string, driver?: string) => Effect.Effect<void>;
    readonly list: Effect.Effect<ReadonlyArray<ProviderMcpSignInNeeded>>;
  }
>()("t3/mcpApps/McpSignInsNeeded") {}

export const layer = Layer.sync(McpSignInsNeeded, () => {
  // By agent and server name: the latest report names the session most likely still running.
  // Agents keep their own sign-ins, so one connecting a server says nothing of another's.
  const servers = new Map<string, ProviderMcpSignInNeeded>();
  const keyOf = (driver: string, server: string) => `${driver}\0${server}`;
  return McpSignInsNeeded.of({
    report: Effect.fn("McpSignInsNeeded.report")(function* (input) {
      const reportedAt = DateTime.formatIso(yield* DateTime.now);
      servers.set(keyOf(input.driver, input.server), { ...input, reportedAt });
    }),
    resolve: Effect.fn("McpSignInsNeeded.resolve")((server, driver) =>
      Effect.sync(() => {
        if (driver !== undefined) {
          servers.delete(keyOf(driver, server));
          return;
        }
        for (const [key, entry] of servers) {
          if (entry.server === server) servers.delete(key);
        }
      }),
    ),
    list: Effect.sync(() =>
      [...servers.values()].toSorted(
        (left, right) =>
          left.server.localeCompare(right.server) || left.driver.localeCompare(right.driver),
      ),
    ),
  });
});

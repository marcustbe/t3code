import { it } from "@effect/vitest";
import { ProviderThreadId, ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { describe, expect } from "vite-plus/test";

import * as McpSignInsNeeded from "./McpSignInsNeeded.ts";

describe("McpSignInsNeeded", () => {
  it.effect("keeps one agent's sign-in when another connects a server of the same name", () =>
    Effect.gen(function* () {
      const needed = yield* McpSignInsNeeded.McpSignInsNeeded;
      const report = (driver: string) =>
        needed.report({
          driver,
          server: "linear",
          threadId: ThreadId.make(`thread-${driver}`),
          providerThreadId: ProviderThreadId.make(`provider-${driver}`),
        });
      yield* report("claudeAgent");
      yield* report("codex");
      yield* needed.resolve("linear", "claudeAgent");
      expect((yield* needed.list).map((entry) => entry.driver)).toEqual(["codex"]);
      yield* report("claudeAgent");
      yield* needed.resolve("linear");
      expect(yield* needed.list).toEqual([]);
    }).pipe(Effect.provide(McpSignInsNeeded.layer)),
  );
});

import { WS_METHODS } from "@t3tools/contracts";
import type { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { createEnvironmentRpcCommand } from "./runtime.ts";

export function createSideQuestionEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    ask: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:threads:side-question",
      tag: WS_METHODS.threadsSideQuestion,
    }),
  };
}

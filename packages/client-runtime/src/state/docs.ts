import {
  type DocsListEvent,
  type EnvironmentId as EnvironmentIdType,
  WS_METHODS,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { AsyncResult, Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createAtomCommandScheduler,
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

export function createDocsEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  const docScheduler = createAtomCommandScheduler();
  const perDoc = {
    mode: "serial" as const,
    key: ({ environmentId, input }: { environmentId: string; input: { id: string } }) =>
      JSON.stringify([environmentId, input.id]),
  };
  const perEnvironment = {
    mode: "serial" as const,
    key: ({ environmentId }: { environmentId: string }) => environmentId,
  };
  const events = createEnvironmentRpcSubscriptionAtomFamily(runtime, {
    label: "environment-data:docs:events",
    tag: WS_METHODS.docsSubscribe,
    // Stream atoms publish only the last value per chunk; every `open` event must arrive.
    transform: (stream) => stream.pipe(Stream.rechunk(1)),
  });
  const list = Atom.family((environmentId: EnvironmentIdType) =>
    Atom.make((get): DocsListEvent | null => {
      const result = get(events({ environmentId, input: {} }));
      if (AsyncResult.isSuccess(result) && result.value.type === "docs") return result.value;
      return Option.getOrNull(get.self<DocsListEvent | null>());
    }).pipe(Atom.withLabel(`environment-data:docs:list:${environmentId}`)),
  );
  const sources = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "environment-data:docs:sources",
    tag: WS_METHODS.docsSources,
    staleTimeMs: 15_000,
    refreshIntervalMs: 60_000,
  });
  const sourceListing = createEnvironmentRpcSubscriptionAtomFamily(runtime, {
    label: "environment-data:docs:source",
    tag: WS_METHODS.docsSubscribeSource,
    idleTtlMs: 30_000,
  });
  return {
    /** Ghost's docs folder, the projects, and added folders. */
    sources: (environmentId: EnvironmentIdType) => sources({ environmentId, input: {} }),
    /** Every doc in one source, live while watched. */
    sourceListing: (environmentId: EnvironmentIdType, sourceId: string) =>
      sourceListing({ environmentId, input: { sourceId } }),
    addFolder: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:docs:add-folder",
      tag: WS_METHODS.docsAddFolder,
      scheduler: docScheduler,
      concurrency: perEnvironment,
    }),
    removeFolder: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:docs:remove-folder",
      tag: WS_METHODS.docsRemoveFolder,
      scheduler: docScheduler,
      concurrency: perEnvironment,
    }),
    /** Every docs event (`docs` snapshots and `open` requests), one per update. */
    events: (environmentId: EnvironmentIdType) => events({ environmentId, input: {} }),
    /** The latest `docs` snapshot, kept while `open` events pass through. */
    list,
    read: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:docs:read",
      tag: WS_METHODS.docsRead,
    }),
    write: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:docs:write",
      tag: WS_METHODS.docsWrite,
      scheduler: docScheduler,
      concurrency: perDoc,
    }),
    create: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:docs:create",
      tag: WS_METHODS.docsCreate,
      scheduler: docScheduler,
      concurrency: perEnvironment,
    }),
    rename: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:docs:rename",
      tag: WS_METHODS.docsRename,
      scheduler: docScheduler,
      concurrency: perDoc,
    }),
    delete: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:docs:delete",
      tag: WS_METHODS.docsDelete,
      scheduler: docScheduler,
      concurrency: perDoc,
    }),
    restore: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:docs:restore",
      tag: WS_METHODS.docsRestore,
      scheduler: docScheduler,
      concurrency: perEnvironment,
    }),
  };
}

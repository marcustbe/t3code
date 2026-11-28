import { useAtomValue } from "@effect/atom-react";
import { createDocsEnvironmentAtoms } from "@t3tools/client-runtime/state/docs";
import {
  type DocsListEvent,
  type DocsSource,
  type DocSummary,
  type EnvironmentId,
  GHOST_DOCS_SOURCE_ID,
} from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";

import { connectionAtomRuntime } from "../connection/runtime";

export const docsEnvironment = createDocsEnvironmentAtoms(connectionAtomRuntime);

const noDocsAtom = Atom.make<DocsListEvent | null>(null).pipe(Atom.withLabel("docs:none"));

/** The environment's docs folder and its docs, newest first; null until the first snapshot. */
export function useDocsList(
  environmentId: EnvironmentId | null | undefined,
): { readonly docsDir: string; readonly docs: ReadonlyArray<DocSummary> } | null {
  return useAtomValue(environmentId ? docsEnvironment.list(environmentId) : noDocsAtom);
}

/** The source a doc id belongs to: `@<sourceId>/…`, or Ghost's own docs folder. */
export function docSourceId(docId: string): string {
  if (!docId.startsWith("@")) return GHOST_DOCS_SOURCE_ID;
  const slash = docId.indexOf("/");
  return slash > 1 ? docId.slice(1, slash) : GHOST_DOCS_SOURCE_ID;
}

/** The doc's path inside its source folder. */
export function docPathInSource(docId: string): string {
  return docId.startsWith("@") ? docId.slice(docId.indexOf("/") + 1) : docId;
}

/** A doc id prefix for a folder in a source (`notes`, `@p-1`, `@p-1/notes`). */
export function docFolderId(sourceId: string, folder: string): string {
  if (sourceId === GHOST_DOCS_SOURCE_ID) return folder;
  return folder ? `@${sourceId}/${folder}` : `@${sourceId}`;
}

export function docAbsolutePath(source: Pick<DocsSource, "root">, docId: string): string {
  return `${source.root.replace(/[\\/]+$/, "")}/${docPathInSource(docId)}`;
}

/** Live docs of the source a doc id belongs to (null until the first listing). */
export const docSiblingsAtom = Atom.family((key: string) => {
  const [environmentId, sourceId] = JSON.parse(key) as [EnvironmentId, string];
  if (sourceId === GHOST_DOCS_SOURCE_ID) {
    return Atom.make((get): ReadonlyArray<DocSummary> | null => {
      return get(docsEnvironment.list(environmentId))?.docs ?? null;
    }).pipe(Atom.withLabel(`docs:siblings:${key}`));
  }
  return Atom.make((get): ReadonlyArray<DocSummary> | null => {
    const result = get(docsEnvironment.sourceListing(environmentId, sourceId));
    return AsyncResult.isSuccess(result) ? result.value.docs : null;
  }).pipe(Atom.withLabel(`docs:siblings:${key}`));
});

export const docSiblingsAtomFor = (environmentId: EnvironmentId, docId: string) =>
  docSiblingsAtom(JSON.stringify([environmentId, docSourceId(docId)]));

const noSiblingsAtom = Atom.make<ReadonlyArray<DocSummary> | null>(null).pipe(
  Atom.withLabel("docs:siblings:none"),
);

/** The doc's latest summary from the live list: undefined while loading, null once it's gone. */
export function useDocSummary(
  environmentId: EnvironmentId | null | undefined,
  docId: string,
): DocSummary | null | undefined {
  const docs = useAtomValue(
    environmentId ? docSiblingsAtomFor(environmentId, docId) : noSiblingsAtom,
  );
  if (docs === null) return undefined;
  return docs.find((doc) => doc.id === docId) ?? null;
}

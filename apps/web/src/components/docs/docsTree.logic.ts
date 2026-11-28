import type { DocSummary } from "@t3tools/contracts";

import { docPathInSource } from "~/state/docs";

export interface DocsTreeFolder {
  readonly kind: "folder";
  readonly name: string;
  /** Path below the source folder, e.g. `Clients/Acme`. */
  readonly path: string;
  readonly children: ReadonlyArray<DocsTreeNode>;
}

export interface DocsTreeNote {
  readonly kind: "note";
  readonly doc: DocSummary;
}

export type DocsTreeNode = DocsTreeFolder | DocsTreeNote;

interface MutableFolder {
  readonly name: string;
  readonly path: string;
  readonly folders: Map<string, MutableFolder>;
  readonly notes: Array<DocSummary>;
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** A source's docs as folders (first) and notes, each sorted by name like a file explorer. */
export function buildDocsTree(docs: ReadonlyArray<DocSummary>): ReadonlyArray<DocsTreeNode> {
  const root: MutableFolder = { name: "", path: "", folders: new Map(), notes: [] };
  for (const doc of docs) {
    const segments = docPathInSource(doc.id).split("/");
    let folder = root;
    for (const name of segments.slice(0, -1)) {
      let next = folder.folders.get(name);
      if (next === undefined) {
        next = {
          name,
          path: folder.path ? `${folder.path}/${name}` : name,
          folders: new Map(),
          notes: [],
        };
        folder.folders.set(name, next);
      }
      folder = next;
    }
    folder.notes.push(doc);
  }
  const freeze = (folder: MutableFolder): ReadonlyArray<DocsTreeNode> => [
    ...[...folder.folders.values()]
      .sort((a, b) => byName.compare(a.name, b.name))
      .map((child): DocsTreeFolder => ({
        kind: "folder",
        name: child.name,
        path: child.path,
        children: freeze(child),
      })),
    ...folder.notes
      .sort((a, b) => byName.compare(a.title, b.title))
      .map((doc): DocsTreeNote => ({ kind: "note", doc })),
  ];
  return freeze(root);
}

/** Tree keys of the source and folders that hold `docId`, so its row can show. */
export function docAncestorKeys(sourceId: string, docId: string): ReadonlyArray<string> {
  const segments = docPathInSource(docId).split("/").slice(0, -1);
  const keys = [sourceTreeKey(sourceId)];
  for (let index = 1; index <= segments.length; index += 1) {
    keys.push(folderTreeKey(sourceId, segments.slice(0, index).join("/")));
  }
  return keys;
}

export const sourceTreeKey = (sourceId: string) => `source:${sourceId}`;
export const folderTreeKey = (sourceId: string, path: string) => `folder:${sourceId}:${path}`;

/** Finds the note a `[[Name]]` link points at: same name, ignoring case, nearest folder first. */
export function resolveWikiLink(
  docs: ReadonlyArray<DocSummary>,
  target: string,
  fromDocId: string,
): DocSummary | null {
  const wanted = target.trim().replace(/\.md$/i, "").toLowerCase();
  const wantedPath = wanted.includes("/") ? wanted : null;
  const candidates = docs.filter((doc) => {
    if (wantedPath !== null) {
      return docPathInSource(doc.id).replace(/\.md$/i, "").toLowerCase().endsWith(wantedPath);
    }
    return doc.title.toLowerCase() === wanted;
  });
  if (candidates.length <= 1) return candidates[0] ?? null;
  const fromFolder = docPathInSource(fromDocId).split("/").slice(0, -1).join("/");
  const shared = (doc: DocSummary) => {
    const folder = docPathInSource(doc.id).split("/").slice(0, -1).join("/");
    let length = 0;
    while (length < folder.length && folder[length] === fromFolder[length]) length += 1;
    return length;
  };
  return [...candidates].sort((a, b) => shared(b) - shared(a))[0] ?? null;
}

import * as Schema from "effect/Schema";

import { IsoDateTime, NonNegativeInt, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const DOC_ID_MAX_LENGTH = 512;
export const DOC_TITLE_MAX_LENGTH = 200;

/**
 * A doc's path below its source folder, always ending in `.md`. Docs in Ghost's own docs folder
 * have no prefix (`Sales page.md`); docs in a project or added folder start with
 * `@<sourceId>/` (`@p-123/notes/Plan.md`).
 */
export const DocId = TrimmedNonEmptyString.check(
  Schema.isMaxLength(DOC_ID_MAX_LENGTH),
  Schema.isPattern(/\.md$/i),
);
export type DocId = typeof DocId.Type;

export const DocTitle = TrimmedNonEmptyString.check(Schema.isMaxLength(DOC_TITLE_MAX_LENGTH));
export type DocTitle = typeof DocTitle.Type;

export const DocSummary = Schema.Struct({
  id: DocId,
  /** The file name without `.md`. */
  title: Schema.String,
  /** Content hash; changes whenever the file's contents change. */
  revision: Schema.String,
  updatedAt: IsoDateTime,
  byteLength: NonNegativeInt,
});
export type DocSummary = typeof DocSummary.Type;

export const Doc = Schema.Struct({
  ...DocSummary.fields,
  contents: Schema.String,
});
export type Doc = typeof Doc.Type;

export const DocsReadInput = Schema.Struct({ id: DocId });
export type DocsReadInput = typeof DocsReadInput.Type;

export const DocsWriteInput = Schema.Struct({
  id: DocId,
  contents: Schema.String,
  /** The revision this edit was based on. A mismatch fails with `conflict` and the current doc. */
  expectedRevision: Schema.String,
});
export type DocsWriteInput = typeof DocsWriteInput.Type;

export const DocsCreateInput = Schema.Struct({
  /** Defaults to "Untitled"; a number is added when the name is taken. */
  title: Schema.optional(DocTitle),
  contents: Schema.optional(Schema.String),
  /** The folder to create it in, as a doc id prefix (`notes`, `@p-123`, `@p-123/notes`). */
  folder: Schema.optional(Schema.String.check(Schema.isMaxLength(DOC_ID_MAX_LENGTH))),
});
export type DocsCreateInput = typeof DocsCreateInput.Type;

export const DocsRenameInput = Schema.Struct({ id: DocId, title: DocTitle });
export type DocsRenameInput = typeof DocsRenameInput.Type;

export const DocsDeleteInput = Schema.Struct({ id: DocId });
export type DocsDeleteInput = typeof DocsDeleteInput.Type;

export const DocsDeleteResult = Schema.Struct({
  id: DocId,
  /** Where the file went, so it can be restored with `docs.restore`. */
  trashedId: Schema.String,
});
export type DocsDeleteResult = typeof DocsDeleteResult.Type;

export const DocsRestoreInput = Schema.Struct({ trashedId: TrimmedNonEmptyString });
export type DocsRestoreInput = typeof DocsRestoreInput.Type;

/** Ghost's own docs folder. Its docs have ids without a source prefix. */
export const GHOST_DOCS_SOURCE_ID = "ghost";

export const DocsSourceKind = Schema.Literals(["ghost", "project", "folder"]);
export type DocsSourceKind = typeof DocsSourceKind.Type;

/** A folder whose Markdown files show in Docs: Ghost's docs folder, a project, or an added folder. */
export const DocsSource = Schema.Struct({
  id: Schema.String,
  kind: DocsSourceKind,
  name: Schema.String,
  /** Absolute path on the environment's machine. */
  root: Schema.String,
});
export type DocsSource = typeof DocsSource.Type;

export const DocsSourcesResult = Schema.Struct({ sources: Schema.Array(DocsSource) });
export type DocsSourcesResult = typeof DocsSourcesResult.Type;

export const DocsSourceInput = Schema.Struct({ sourceId: Schema.String });
export type DocsSourceInput = typeof DocsSourceInput.Type;

/** Every doc in a source, newest first. First one on subscribe, then one per change on disk. */
export const DocsSourceListing = Schema.Struct({
  sourceId: Schema.String,
  docs: Schema.Array(DocSummary),
  /** The scan stopped at its limit, so some docs are missing. */
  truncated: Schema.Boolean,
});
export type DocsSourceListing = typeof DocsSourceListing.Type;

export const DocsAddFolderInput = Schema.Struct({ path: TrimmedNonEmptyString });
export type DocsAddFolderInput = typeof DocsAddFolderInput.Type;

export const DocsFailure = Schema.Literals([
  "not_found",
  "conflict",
  "invalid_id",
  "already_exists",
  "operation_failed",
]);
export type DocsFailure = typeof DocsFailure.Type;

export class DocsError extends Schema.TaggedError<DocsError>()("DocsError", {
  failure: DocsFailure,
  message: Schema.String,
  id: Schema.optional(Schema.String),
  /** Set on `conflict`: the doc as it is now, so the client can merge and retry. */
  current: Schema.optional(Doc),
  cause: Schema.optional(Schema.Defect()),
}) {}

export const DocsListEvent = Schema.Struct({
  type: Schema.Literal("docs"),
  /** Absolute path of the docs folder on the environment's machine. */
  docsDir: Schema.String,
  /** Newest first. */
  docs: Schema.Array(DocSummary),
});
export type DocsListEvent = typeof DocsListEvent.Type;

/** An agent asked for a doc to be shown beside its thread. */
export const DocsOpenEvent = Schema.Struct({
  type: Schema.Literal("open"),
  id: DocId,
  threadId: Schema.optional(ThreadId),
  requestId: Schema.String,
});
export type DocsOpenEvent = typeof DocsOpenEvent.Type;

/** First event is always a `docs` snapshot; another follows every change on disk. */
export const DocsEvent = Schema.Union([DocsListEvent, DocsOpenEvent]);
export type DocsEvent = typeof DocsEvent.Type;

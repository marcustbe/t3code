import {
  type Doc,
  DocsError,
  type DocsCreateInput,
  type DocsDeleteInput,
  type DocsDeleteResult,
  type DocsEvent,
  type DocsFailure,
  type DocsListEvent,
  type DocsOpenEvent,
  type DocsReadInput,
  type DocsRenameInput,
  type DocsRestoreInput,
  type DocSummary,
  type DocsWriteInput,
  type DocsAddFolderInput,
  type DocsSource,
  type DocsSourceInput,
  type DocsSourceListing,
  DOC_TITLE_MAX_LENGTH,
  GHOST_DOCS_SOURCE_ID,
  type ThreadId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import * as Equal from "effect/Equal";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type { PlatformError } from "effect/PlatformError";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";

const TRASH_DIR = ".trash";
const DEFAULT_TITLE = "Untitled";
/** Bounds a scan of a folder someone filled by accident, such as a cloned repository. */
const MAX_LISTED_DOCS = 2000;
const MAX_SCAN_DEPTH = 8;
/** Added folders, kept beside the docs (a dot file, so it never lists as a doc). */
const SOURCES_FILE = ".sources.json";
/** Build output and dependency folders a project scan skips, besides every dot folder. */
const SKIPPED_PROJECT_FOLDERS = new Set([
  "node_modules",
  "dist",
  "build",
  "out",
  "target",
  "vendor",
  "Pods",
  "DerivedData",
  "coverage",
  "__pycache__",
]);
const sourcePrefix = (sourceId: string) =>
  sourceId === GHOST_DOCS_SOURCE_ID ? "" : `@${sourceId}/`;

const docExtension = /\.md$/i;
// Characters macOS or Windows refuse in a file name, and control characters.
const illegalNameCharacters = /[/\\:*?"<>|\u0000-\u001f\u007f]/g;
const windowsReservedName = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

interface Snapshot {
  readonly seq: number;
  readonly docs: ReadonlyArray<DocSummary>;
}

type Published =
  | { readonly kind: "docs"; readonly snapshot: Snapshot }
  | { readonly kind: "open"; readonly event: DocsOpenEvent };

interface CachedRevision {
  readonly key: string;
  readonly revision: string;
}

/** A source folder as docs are resolved against it. */
interface Root {
  readonly sourceId: string;
  readonly dir: string;
  readonly realDir: string;
  /** Prepended to paths below `dir` to make doc ids; empty for Ghost's docs folder. */
  readonly prefix: string;
  /** Projects skip build and dependency folders. */
  readonly skipBuildFolders: boolean;
}

/** A doc's absolute location, after its id was checked to stay inside its source folder. */
interface ResolvedDoc {
  readonly id: string;
  readonly absolutePath: string;
}

const fail = (
  failure: DocsFailure,
  message: string,
  extra: { readonly id?: string; readonly current?: Doc; readonly cause?: unknown } = {},
) => Effect.fail(new DocsError({ failure, message, ...extra }));

const isNotFound = (error: PlatformError) =>
  error.reason._tag === "NotFound" || error.reason._tag === "BadResource";

const isAlreadyExists = (error: PlatformError) => error.reason._tag === "AlreadyExists";

/** Turns a title into a file name: no path separators or characters macOS or Windows refuse. */
const sanitizeDocTitle = (title: string | undefined): string => {
  let name = (title ?? "")
    .replace(illegalNameCharacters, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(docExtension, "")
    // Leading dots would hide the doc; trailing dots and spaces are dropped by Windows.
    .replace(/^[.\s]+/, "")
    .replace(/[.\s]+$/, "")
    .slice(0, DOC_TITLE_MAX_LENGTH)
    .trim();
  if (name.length === 0) name = DEFAULT_TITLE;
  if (windowsReservedName.test(name)) name = `${name} doc`;
  return name;
};

const titleOf = (id: string) => (id.split("/").at(-1) ?? id).replace(docExtension, "");

/** Splits an id into folder segments, refusing anything that could leave or hide in the docs folder. */
const idSegments = (id: string): ReadonlyArray<string> | undefined => {
  if (id.length === 0 || id.includes("\\") || id.includes("\0")) return undefined;
  if (id.startsWith("/") || /^[A-Za-z]:/.test(id)) return undefined;
  const segments = id.split("/");
  for (const segment of segments) {
    if (segment.length === 0 || segment.startsWith(".") || segment.trim() !== segment) {
      return undefined;
    }
  }
  return docExtension.test(segments.at(-1) ?? "") ? segments : undefined;
};

export class DocsService extends Context.Service<
  DocsService,
  {
    /** Absolute path of the docs folder. */
    readonly docsDir: string;
    /** Rescans the folder; subscribers get a new snapshot when it changed. Newest first. */
    readonly list: Effect.Effect<ReadonlyArray<DocSummary>>;
    readonly read: (input: DocsReadInput) => Effect.Effect<Doc, DocsError>;
    /** Fails with `conflict` and the doc on disk when `expectedRevision` is stale. */
    readonly write: (input: DocsWriteInput) => Effect.Effect<DocSummary, DocsError>;
    readonly create: (input: DocsCreateInput) => Effect.Effect<Doc, DocsError>;
    readonly rename: (input: DocsRenameInput) => Effect.Effect<DocSummary, DocsError>;
    /** Moves the doc to the folder's `.trash`; `restore` brings it back. */
    readonly delete: (input: DocsDeleteInput) => Effect.Effect<DocsDeleteResult, DocsError>;
    readonly restore: (input: DocsRestoreInput) => Effect.Effect<DocSummary, DocsError>;
    /**
     * Asks clients to show a doc, beside `threadId` when given. `path` is a doc id or an
     * absolute path inside the docs folder.
     */
    readonly requestOpen: (input: {
      readonly path: string;
      readonly threadId?: ThreadId | undefined;
    }) => Effect.Effect<
      { readonly id: string; readonly path: string; readonly docsDir: string },
      DocsError
    >;
    /** A `docs` snapshot first, then one per change on disk, plus `open` requests. */
    readonly streamEvents: Stream.Stream<DocsEvent>;
    /** Ghost's docs folder, then every project, then the added folders. */
    readonly sources: Effect.Effect<ReadonlyArray<DocsSource>>;
    /** Every doc in a source now, then again after each change on disk. */
    readonly streamSource: (input: DocsSourceInput) => Stream.Stream<DocsSourceListing, DocsError>;
    readonly addFolder: (input: DocsAddFolderInput) => Effect.Effect<DocsSource, DocsError>;
    readonly removeFolder: (input: DocsSourceInput) => Effect.Effect<void, DocsError>;
  }
>()("t3/docs/DocsService") {}

const make = Effect.gen(function* () {
  const { docsDir } = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const digester = yield* Digest.Digest;
  const random = yield* SecureRandom.SecureRandom;
  // Optional so the docs folder works without projects (tests, minimal servers).
  const projectStore = yield* Effect.serviceOption(ProjectStore.ProjectStoreV2);

  yield* fs.makeDirectory(docsDir, { recursive: true }).pipe(Effect.ignoreCause({ log: true }));
  // Agents may pass paths through a symlinked home, and ids must resolve inside the real folder.
  const realDocsDir = yield* fs.realPath(docsDir).pipe(Effect.orElseSucceed(() => docsDir));

  const published = yield* PubSub.unbounded<Published>();
  const latest = yield* Ref.make<Snapshot>({ seq: 0, docs: [] });
  const revisions = new Map<string, CachedRevision>();
  // Scans run one at a time so an older scan never publishes after a newer one.
  const scanLock = yield* Semaphore.make(1);
  // Check-then-write operations run one at a time so two edits cannot both pass a revision check.
  const mutationLock = yield* Semaphore.make(1);

  const revisionOf = (bytes: Uint8Array) =>
    digester.digest(Digest.sha256, bytes).pipe(
      Effect.map((digest) => Hex.encode(digest).slice(0, 16)),
      Effect.orDie,
    );

  const isInside = (root: string, candidate: string) => {
    const relative = path.relative(root, candidate);
    return relative.length > 0 && !relative.startsWith("..") && !path.isAbsolute(relative);
  };

  const ghostRoot: Root = {
    sourceId: GHOST_DOCS_SOURCE_ID,
    dir: docsDir,
    realDir: realDocsDir,
    prefix: "",
    skipBuildFolders: false,
  };
  const sourcesFile = path.join(docsDir, SOURCES_FILE);

  const readAddedFolders = fs.readFileString(sourcesFile).pipe(
    Effect.map((text): ReadonlyArray<string> => {
      try {
        const parsed: unknown = JSON.parse(text);
        const folders = (parsed as { folders?: unknown } | null)?.folders;
        return Array.isArray(folders)
          ? folders.filter((entry): entry is string => typeof entry === "string")
          : [];
      } catch {
        return [];
      }
    }),
    Effect.orElseSucceed((): ReadonlyArray<string> => []),
  );

  const folderSourceId = (folder: string) =>
    digester.digest(Digest.sha256, new TextEncoder().encode(folder)).pipe(
      Effect.map((digest) => `f-${Hex.encode(digest).slice(0, 12)}`),
      Effect.orDie,
    );

  const sources: DocsService["Service"]["sources"] = Effect.gen(function* () {
    const list: Array<DocsSource> = [
      { id: GHOST_DOCS_SOURCE_ID, kind: "ghost", name: "Ghost", root: docsDir },
    ];
    if (Option.isSome(projectStore)) {
      const projects = yield* projectStore.value.listShells().pipe(Effect.orElseSucceed(() => []));
      for (const project of projects) {
        if (project.archivedAt) continue;
        list.push({
          id: `p-${project.id.replaceAll("/", "_")}`,
          kind: "project",
          name: project.title,
          root: project.workspaceRoot,
        });
      }
    }
    for (const folder of yield* readAddedFolders) {
      list.push({
        id: yield* folderSourceId(folder),
        kind: "folder",
        name: path.basename(folder) || folder,
        root: folder,
      });
    }
    // The same folder shows once, under its first name (Ghost, then the project).
    const seen = new Set<string>();
    return list.filter((source) => {
      const key = path.resolve(source.root);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }).pipe(Effect.withSpan("DocsService.sources"));

  const rootOf = (source: DocsSource) =>
    source.kind === "ghost"
      ? Effect.succeed(ghostRoot)
      : fs.realPath(source.root).pipe(
          Effect.orElseSucceed(() => source.root),
          Effect.map((realDir): Root => ({
            sourceId: source.id,
            dir: source.root,
            realDir,
            prefix: sourcePrefix(source.id),
            skipBuildFolders: source.kind === "project",
          })),
        );

  const findRoot = Effect.fn("DocsService.findRoot")(function* (sourceId: string) {
    if (sourceId === GHOST_DOCS_SOURCE_ID) return ghostRoot;
    const source = (yield* sources).find((candidate) => candidate.id === sourceId);
    if (source === undefined) {
      return yield* fail("not_found", `There is no docs source "${sourceId}".`);
    }
    return yield* rootOf(source);
  });

  /** Checks the id and that its nearest existing ancestor resolves inside its source folder. */
  const resolveId = Effect.fn("DocsService.resolveId")(function* (id: string) {
    let root = ghostRoot;
    let rest = id;
    if (id.startsWith("@")) {
      const slash = id.indexOf("/");
      if (slash < 2) {
        return yield* fail("invalid_id", `"${id}" is not a doc in a docs folder.`, { id });
      }
      root = yield* findRoot(id.slice(1, slash)).pipe(
        Effect.mapError(
          (error) => new DocsError({ failure: error.failure, message: error.message, id }),
        ),
      );
      rest = id.slice(slash + 1);
    }
    const segments = idSegments(rest);
    if (segments === undefined) {
      return yield* fail("invalid_id", `"${id}" is not a doc in a docs folder.`, { id });
    }
    const absolutePath = path.join(root.dir, ...segments);
    let probe = absolutePath;
    while (true) {
      const real = yield* fs.realPath(probe).pipe(Effect.option);
      if (Option.isSome(real)) {
        if (real.value !== root.realDir && !isInside(root.realDir, real.value)) {
          return yield* fail("invalid_id", `"${id}" resolves outside its docs folder.`, { id });
        }
        break;
      }
      const parent = path.dirname(probe);
      if (parent === probe || !isInside(root.dir, parent)) break;
      probe = parent;
    }
    return { id: root.prefix + segments.join("/"), absolutePath } satisfies ResolvedDoc;
  });

  const summaryFor = Effect.fn("DocsService.summaryFor")(function* (
    resolved: ResolvedDoc,
    bytes?: Uint8Array,
  ) {
    const info = yield* fs.stat(resolved.absolutePath);
    if (info.type !== "File") {
      return yield* Effect.fail(undefined);
    }
    const mtimeMs = Option.match(info.mtime, { onNone: () => 0, onSome: (date) => date.getTime() });
    const key = `${mtimeMs}:${info.size}`;
    let revision = revisions.get(resolved.absolutePath);
    if (bytes !== undefined || revision?.key !== key) {
      const contents = bytes ?? (yield* fs.readFile(resolved.absolutePath));
      revision = { key, revision: yield* revisionOf(contents) };
      revisions.set(resolved.absolutePath, revision);
    }
    return {
      id: resolved.id,
      title: titleOf(resolved.id),
      revision: revision.revision,
      updatedAt: DateTime.formatIso(DateTime.makeUnsafe(mtimeMs)),
      byteLength: Number(info.size),
    } satisfies DocSummary;
  });

  // Untraced: it recurses once per folder within the traced scan.
  const scanFolder = Effect.fnUntraced(function* (
    root: Root,
    relative: ReadonlyArray<string>,
    depth: number,
    into: Array<DocSummary>,
  ): Effect.fn.Return<void, never> {
    const entries = yield* fs
      .readDirectoryEntries(path.join(root.dir, ...relative))
      .pipe(Effect.orElseSucceed(() => []));
    for (const entry of entries) {
      if (into.length >= MAX_LISTED_DOCS) return;
      // Dot entries hold the trash and in-progress writes. Symlinks could lead out of the folder.
      if (entry.name.startsWith(".")) continue;
      const segments = [...relative, entry.name];
      if (entry.type === "Directory") {
        if (root.skipBuildFolders && SKIPPED_PROJECT_FOLDERS.has(entry.name)) continue;
        if (depth < MAX_SCAN_DEPTH) yield* scanFolder(root, segments, depth + 1, into);
        continue;
      }
      if (entry.type !== "File" || !docExtension.test(entry.name)) continue;
      const rest = segments.join("/");
      if (idSegments(rest) === undefined) continue;
      const summary = yield* summaryFor({
        id: root.prefix + rest,
        absolutePath: path.join(root.dir, ...segments),
      }).pipe(Effect.option);
      if (Option.isSome(summary)) into.push(summary.value);
    }
  });

  const newestFirst = (a: DocSummary, b: DocSummary) =>
    a.updatedAt === b.updatedAt ? a.id.localeCompare(b.id) : a.updatedAt < b.updatedAt ? 1 : -1;

  const refresh = scanLock
    .withPermits(1)(
      Effect.gen(function* () {
        const docs: Array<DocSummary> = [];
        yield* scanFolder(ghostRoot, [], 0, docs);
        docs.sort(newestFirst);
        // Drop cached revisions of files in the docs folder that are gone.
        const present = new Set(docs.map((doc) => path.join(docsDir, ...doc.id.split("/"))));
        for (const key of revisions.keys()) {
          if (isInside(docsDir, key) && !present.has(key)) revisions.delete(key);
        }
        const [changed, snapshot] = yield* Ref.modify(
          latest,
          (previous): readonly [readonly [boolean, Snapshot], Snapshot] => {
            if (Equal.equals(previous.docs, docs) && previous.seq > 0) {
              return [[false, previous], previous];
            }
            const next: Snapshot = { seq: previous.seq + 1, docs };
            return [[true, next], next];
          },
        );
        if (changed) yield* PubSub.publish(published, { kind: "docs", snapshot });
        return snapshot;
      }),
    )
    .pipe(Effect.withSpan("DocsService.refresh"));

  const listEvent = (snapshot: Snapshot): DocsListEvent => ({
    type: "docs",
    docsDir,
    docs: snapshot.docs,
  });

  const readResolved = Effect.fn("DocsService.readResolved")(function* (resolved: ResolvedDoc) {
    const bytes = yield* fs.readFile(resolved.absolutePath).pipe(
      Effect.catch((error) =>
        isNotFound(error)
          ? fail("not_found", `"${resolved.id}" does not exist.`, { id: resolved.id })
          : fail("operation_failed", `"${resolved.id}" could not be read.`, {
              id: resolved.id,
              cause: error,
            }),
      ),
    );
    const summary = yield* summaryFor(resolved, bytes).pipe(
      Effect.catch(() =>
        fail("not_found", `"${resolved.id}" does not exist.`, { id: resolved.id }),
      ),
    );
    return { ...summary, contents: new TextDecoder().decode(bytes) } satisfies Doc;
  });

  const tempPathBeside = Effect.fn("DocsService.tempPathBeside")(function* (target: string) {
    const suffix = (yield* random.uuidV4().pipe(Effect.orDie)).slice(0, 8);
    return path.join(path.dirname(target), `.${path.basename(target)}.${suffix}.tmp`);
  });

  const operationFailed = (id: string, verb: string) => (cause: unknown) =>
    new DocsError({
      failure: "operation_failed",
      message: `"${id}" could not be ${verb}.`,
      id,
      cause,
    });

  /** Writes beside the target, then renames over it, so readers never see half a doc. */
  const replaceAtomically = Effect.fn("DocsService.replaceAtomically")(function* (
    target: string,
    bytes: Uint8Array,
  ) {
    const temp = yield* tempPathBeside(target);
    yield* fs.writeFile(temp, bytes, { flag: "wx" }).pipe(
      Effect.andThen(fs.rename(temp, target)),
      Effect.tapError(() => fs.remove(temp, { force: true }).pipe(Effect.ignore)),
    );
  });

  /** Puts a new file at `target` only if nothing is there, without exposing half a doc. */
  const createExclusive = Effect.fn("DocsService.createExclusive")(function* (
    target: string,
    bytes: Uint8Array,
  ) {
    const temp = yield* tempPathBeside(target);
    yield* fs.writeFile(temp, bytes, { flag: "wx" });
    yield* fs
      .link(temp, target)
      .pipe(Effect.ensuring(fs.remove(temp, { force: true }).pipe(Effect.ignore)));
  });

  /** Renames, or copies and removes when the two paths are on different disks. */
  const moveFile = (from: string, to: string) =>
    fs.rename(from, to).pipe(
      Effect.catchIf(
        (error) => error.reason._tag !== "NotFound",
        () => fs.copyFile(from, to).pipe(Effect.andThen(fs.remove(from))),
      ),
    );

  /** Puts `from` at `to` only if nothing is there, across disks too. */
  const moveExclusive = (from: string, to: string) =>
    fs.link(from, to).pipe(
      Effect.catchIf(
        (error) => !isAlreadyExists(error) && error.reason._tag !== "NotFound",
        () => fs.readFile(from).pipe(Effect.flatMap((bytes) => createExclusive(to, bytes))),
      ),
      Effect.andThen(fs.remove(from)),
    );

  /** `name.md`, then `name 2.md`, `name 3.md`... in `folder`, the first `place` accepts. */
  const placeUnique = Effect.fn("DocsService.placeUnique")(function* (
    folder: ReadonlyArray<string>,
    name: string,
    place: (resolved: ResolvedDoc) => Effect.Effect<void, PlatformError>,
  ) {
    for (let attempt = 1; attempt <= 1000; attempt += 1) {
      const fileName = `${attempt === 1 ? name : `${name} ${attempt}`}.md`;
      const resolved = yield* resolveId([...folder, fileName].join("/"));
      const taken = yield* fs.exists(resolved.absolutePath).pipe(Effect.orElseSucceed(() => true));
      if (taken) continue;
      const placed = yield* place(resolved).pipe(
        Effect.as(true),
        Effect.catch((error) =>
          isAlreadyExists(error)
            ? Effect.succeed(false)
            : Effect.fail(operationFailed(resolved.id, "saved")(error)),
        ),
      );
      if (placed) return resolved;
    }
    return yield* fail("already_exists", `No free name for "${name}" in the docs folder.`);
  });

  const read: DocsService["Service"]["read"] = Effect.fn("DocsService.read")(function* (input) {
    return yield* readResolved(yield* resolveId(input.id));
  });

  const write: DocsService["Service"]["write"] = Effect.fn("DocsService.write")(function* (input) {
    const resolved = yield* resolveId(input.id);
    const summary = yield* mutationLock.withPermits(1)(
      Effect.gen(function* () {
        const current = yield* readResolved(resolved);
        if (current.revision !== input.expectedRevision) {
          return yield* fail("conflict", `"${resolved.id}" changed since it was read.`, {
            id: resolved.id,
            current,
          });
        }
        const bytes = new TextEncoder().encode(input.contents);
        yield* replaceAtomically(resolved.absolutePath, bytes).pipe(
          Effect.mapError(operationFailed(resolved.id, "saved")),
        );
        return yield* summaryFor(resolved, bytes).pipe(
          Effect.mapError(operationFailed(resolved.id, "saved")),
        );
      }),
    );
    yield* refresh;
    return summary;
  });

  const create: DocsService["Service"]["create"] = Effect.fn("DocsService.create")(
    function* (input) {
      const bytes = new TextEncoder().encode(input.contents ?? "");
      const folder = (input.folder ?? "").split("/").filter((segment) => segment.length > 0);
      const resolved = yield* mutationLock.withPermits(1)(
        placeUnique(folder, sanitizeDocTitle(input.title), (target) =>
          fs
            .makeDirectory(path.dirname(target.absolutePath), { recursive: true })
            .pipe(Effect.andThen(createExclusive(target.absolutePath, bytes))),
        ),
      );
      yield* refresh;
      return yield* readResolved(resolved);
    },
  );

  const rename: DocsService["Service"]["rename"] = Effect.fn("DocsService.rename")(
    function* (input) {
      const source = yield* resolveId(input.id);
      const folder = source.id.split("/").slice(0, -1);
      const target = yield* resolveId([...folder, `${sanitizeDocTitle(input.title)}.md`].join("/"));
      const summary = yield* mutationLock.withPermits(1)(
        Effect.gen(function* () {
          const sourceInfo = yield* fs
            .stat(source.absolutePath)
            .pipe(
              Effect.catch(() =>
                fail("not_found", `"${source.id}" does not exist.`, { id: source.id }),
              ),
            );
          if (target.id !== source.id) {
            const targetInfo = yield* fs.stat(target.absolutePath).pipe(Effect.option);
            // On a case-insensitive disk, "plan.md" to "Plan.md" finds the doc itself.
            const caseOnly =
              Option.isSome(targetInfo) &&
              Option.isSome(sourceInfo.ino) &&
              targetInfo.value.dev === sourceInfo.dev &&
              Equal.equals(targetInfo.value.ino, sourceInfo.ino);
            if (Option.isSome(targetInfo) && !caseOnly) {
              return yield* fail("already_exists", `"${target.id}" already exists.`, {
                id: target.id,
              });
            }
            yield* fs
              .rename(source.absolutePath, target.absolutePath)
              .pipe(Effect.mapError(operationFailed(source.id, "renamed")));
            revisions.delete(source.absolutePath);
          }
          return yield* summaryFor(target).pipe(
            Effect.mapError(operationFailed(target.id, "renamed")),
          );
        }),
      );
      yield* refresh;
      return summary;
    },
  );

  const trashStamp = Effect.gen(function* () {
    const now = yield* DateTime.now;
    return DateTime.formatIso(now).replace(/[:.]/g, "-");
  });

  const remove: DocsService["Service"]["delete"] = Effect.fn("DocsService.delete")(
    function* (input) {
      const resolved = yield* resolveId(input.id);
      const trashedId = yield* mutationLock.withPermits(1)(
        Effect.gen(function* () {
          const info = yield* fs.stat(resolved.absolutePath).pipe(Effect.option);
          if (Option.isNone(info) || info.value.type !== "File") {
            return yield* fail("not_found", `"${resolved.id}" does not exist.`, {
              id: resolved.id,
            });
          }
          const stamp = yield* trashStamp;
          // The stamp folder keeps the doc's own folders, so restore puts it back where it was.
          const trashed = [TRASH_DIR, stamp, resolved.id].join("/");
          const destination = path.join(docsDir, ...trashed.split("/"));
          yield* fs
            .makeDirectory(path.dirname(destination), { recursive: true })
            .pipe(
              Effect.andThen(moveFile(resolved.absolutePath, destination)),
              Effect.mapError(operationFailed(resolved.id, "moved to the trash")),
            );
          revisions.delete(resolved.absolutePath);
          return trashed;
        }),
      );
      yield* refresh;
      return { id: resolved.id, trashedId };
    },
  );

  const restore: DocsService["Service"]["restore"] = Effect.fn("DocsService.restore")(
    function* (input) {
      const [trash, stamp, ...rest] = input.trashedId.split("/");
      const id = rest.join("/");
      if (trash !== TRASH_DIR || !stamp || stamp.startsWith(".") || idSegments(id) === undefined) {
        return yield* fail("invalid_id", `"${input.trashedId}" is not a doc in the trash.`, {
          id: input.trashedId,
        });
      }
      const trashFolder = path.join(docsDir, TRASH_DIR, stamp);
      const source = path.join(trashFolder, ...rest);
      const sourceReal = yield* fs
        .realPath(source)
        .pipe(
          Effect.catch(() =>
            fail("not_found", `"${input.trashedId}" is not in the trash.`, { id: input.trashedId }),
          ),
        );
      if (!isInside(path.join(realDocsDir, TRASH_DIR), sourceReal)) {
        return yield* fail("invalid_id", `"${input.trashedId}" is not a doc in the trash.`, {
          id: input.trashedId,
        });
      }
      const folder = rest.slice(0, -1);
      const name = titleOf(id);
      const restored = yield* mutationLock.withPermits(1)(
        Effect.gen(function* () {
          const target = yield* placeUnique(folder, name, (resolved) =>
            fs
              .makeDirectory(path.dirname(resolved.absolutePath), { recursive: true })
              .pipe(Effect.andThen(moveExclusive(source, resolved.absolutePath))),
          );
          // Drops the stamp folder once no file is left in it, its emptied subfolders included.
          const leftovers = yield* fs.readDirectory(trashFolder, { recursive: true }).pipe(
            Effect.flatMap((entries) =>
              Effect.forEach(entries, (entry) => fs.stat(path.join(trashFolder, entry))),
            ),
            Effect.option,
          );
          if (
            Option.isSome(leftovers) &&
            leftovers.value.every((info) => info.type === "Directory")
          ) {
            yield* fs.remove(trashFolder, { recursive: true }).pipe(Effect.ignore);
          }
          return yield* summaryFor(target).pipe(
            Effect.mapError(operationFailed(target.id, "restored")),
          );
        }),
      );
      yield* refresh;
      return restored;
    },
  );

  const requestOpen: DocsService["Service"]["requestOpen"] = Effect.fn("DocsService.requestOpen")(
    function* (input) {
      const given = input.path.trim();
      let id = given;
      if (path.isAbsolute(given)) {
        const roots = yield* Effect.forEach(yield* sources, rootOf);
        let match: { readonly root: Root; readonly dir: string } | undefined;
        for (const root of roots) {
          for (const dir of [root.dir, root.realDir]) {
            // The deepest folder wins, so a doc in a project inside another resolves to it.
            if (isInside(dir, given) && (match === undefined || dir.length > match.dir.length)) {
              match = { root, dir };
            }
          }
        }
        if (match === undefined) {
          return yield* fail(
            "invalid_id",
            `"${given}" is outside every docs folder. Docs live in ${docsDir} or in a project folder.`,
          );
        }
        id = match.root.prefix + path.relative(match.dir, given).split(path.sep).join("/");
      }
      const resolved = yield* resolveId(id).pipe(
        Effect.mapError(
          (error) =>
            new DocsError({ ...error, message: `${error.message} Docs live in ${docsDir}.` }),
        ),
      );
      const info = yield* fs.stat(resolved.absolutePath).pipe(Effect.option);
      if (Option.isNone(info) || info.value.type !== "File") {
        return yield* fail(
          "not_found",
          `"${resolved.id}" does not exist. Write it in ${docsDir} first.`,
          { id: resolved.id },
        );
      }
      const requestId = yield* random.uuidV4().pipe(Effect.orDie);
      // Clients list the doc before they show it, so the snapshot goes out first.
      yield* refresh;
      yield* PubSub.publish(published, {
        kind: "open",
        event: {
          type: "open",
          id: resolved.id,
          requestId,
          ...(input.threadId === undefined ? {} : { threadId: input.threadId }),
        },
      });
      return { id: resolved.id, path: resolved.absolutePath, docsDir };
    },
  );

  // Watch the folder; a save emits several events and fs.watch can fire before content is flushed.
  const watcherScope = yield* Scope.make("sequential");
  yield* Effect.addFinalizer(() => Scope.close(watcherScope, Exit.void));
  const watcherReady = yield* Deferred.make<void>();
  yield* refresh;
  yield* fs
    .watch(docsDir, {
      recursive: true,
      onReady: () => {
        Deferred.doneUnsafe(watcherReady, Exit.void);
      },
    })
    .pipe(
      Stream.debounce(Duration.millis(100)),
      Stream.runForEach(() => refresh.pipe(Effect.ignoreCause({ log: true }))),
      Effect.ignoreCause({ log: true }),
      Effect.ensuring(Deferred.done(watcherReady, Exit.void)),
      Effect.forkIn(watcherScope),
    );
  // Changes made right after startup must not slip past a watcher that is not installed yet.
  yield* Deferred.await(watcherReady);

  const listSource = Effect.fn("DocsService.listSource")(function* (root: Root) {
    const docs: Array<DocSummary> = [];
    yield* scanFolder(root, [], 0, docs);
    docs.sort(newestFirst);
    // Drop cached revisions of files in this folder that are gone. Ghost's docs folder,
    // which a project scan never reaches (a dot folder), is left to `refresh`.
    const present = new Set(
      docs.map((doc) => path.join(root.dir, ...doc.id.slice(root.prefix.length).split("/"))),
    );
    for (const key of revisions.keys()) {
      if (
        isInside(root.dir, key) &&
        !present.has(key) &&
        (root.sourceId === GHOST_DOCS_SOURCE_ID || !isInside(docsDir, key))
      ) {
        revisions.delete(key);
      }
    }
    return {
      sourceId: root.sourceId,
      docs,
      truncated: docs.length >= MAX_LISTED_DOCS,
    } satisfies DocsSourceListing;
  });

  /**
   * Only a doc, or a path with no extension (a folder created, removed or renamed), can change
   * a listing. Changes inside dot folders and build output never do.
   */
  const touchesDocs = (root: Root, changed: string) => {
    const relative = path.isAbsolute(changed) ? path.relative(root.dir, changed) : changed;
    const parts = relative.split(path.sep);
    const name = parts.at(-1) ?? "";
    if (name.startsWith(".") || !(docExtension.test(name) || path.extname(name) === "")) {
      return false;
    }
    return !parts.some(
      (part) =>
        part.startsWith(".") || (root.skipBuildFolders && SKIPPED_PROJECT_FOLDERS.has(part)),
    );
  };

  /** One watcher and listing per source, shared by its subscribers and closed with the last. */
  interface SharedSource {
    readonly scope: Scope.Closeable;
    readonly changes: PubSub.PubSub<{ readonly seq: number; readonly listing: DocsSourceListing }>;
    latest: { readonly seq: number; readonly listing: DocsSourceListing };
    watching: boolean;
    subscribers: number;
  }
  const sharedSources = new Map<string, SharedSource>();
  const sharedSourcesLock = yield* Semaphore.make(1);

  const startSharedSource = Effect.fnUntraced(function* (root: Root) {
    const scope = yield* Scope.make("sequential");
    const changes = yield* PubSub.unbounded<{
      readonly seq: number;
      readonly listing: DocsSourceListing;
    }>();
    yield* Scope.addFinalizer(scope, PubSub.shutdown(changes));
    const ready = yield* Deferred.make<void>();
    const shared: SharedSource = {
      scope,
      changes,
      latest: { seq: 0, listing: { sourceId: root.sourceId, docs: [], truncated: false } },
      watching: true,
      subscribers: 0,
    };
    yield* fs
      .watch(root.dir, {
        recursive: true,
        onReady: () => {
          Deferred.doneUnsafe(ready, Exit.void);
        },
      })
      .pipe(
        Stream.filter((event) => touchesDocs(root, event.path)),
        Stream.debounce(Duration.millis(150)),
        Stream.runForEach(() =>
          listSource(root).pipe(
            Effect.flatMap((listing) => {
              if (Equal.equals(listing.docs, shared.latest.listing.docs)) return Effect.void;
              shared.latest = { seq: shared.latest.seq + 1, listing };
              return PubSub.publish(changes, shared.latest);
            }),
          ),
        ),
        // A folder that can't be watched still lists, afresh for each subscriber.
        Effect.ignoreCause({ log: true }),
        Effect.ensuring(
          Effect.sync(() => {
            shared.watching = false;
          }).pipe(Effect.andThen(Deferred.done(ready, Exit.void))),
        ),
        Effect.forkIn(scope),
      );
    // Changes made right after the first listing must not slip past a watcher not yet installed.
    yield* Deferred.await(ready);
    shared.latest = { seq: 1, listing: yield* listSource(root) };
    return shared;
  });

  const acquireSharedSource = (root: Root) =>
    sharedSourcesLock.withPermits(1)(
      Effect.gen(function* () {
        let shared = sharedSources.get(root.sourceId);
        if (shared === undefined) {
          shared = yield* startSharedSource(root);
          sharedSources.set(root.sourceId, shared);
        } else if (!shared.watching) {
          shared.latest = { seq: shared.latest.seq + 1, listing: yield* listSource(root) };
        }
        shared.subscribers += 1;
        return shared;
      }),
    );

  const releaseSharedSource = (sourceId: string, shared: SharedSource) =>
    sharedSourcesLock.withPermits(1)(
      Effect.gen(function* () {
        shared.subscribers -= 1;
        if (shared.subscribers > 0) return;
        if (sharedSources.get(sourceId) === shared) sharedSources.delete(sourceId);
        yield* Scope.close(shared.scope, Exit.void);
      }),
    );
  yield* Effect.addFinalizer(() =>
    Effect.forEach([...sharedSources.values()], (shared) => Scope.close(shared.scope, Exit.void), {
      discard: true,
    }),
  );

  const streamSource: DocsService["Service"]["streamSource"] = (input) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const root = yield* findRoot(input.sourceId);
        const shared = yield* Effect.acquireRelease(acquireSharedSource(root), (acquired) =>
          releaseSharedSource(root.sourceId, acquired),
        );
        // Subscribe before reading the latest listing so no change between the two is lost.
        const subscription = yield* PubSub.subscribe(shared.changes);
        const first = shared.latest;
        return Stream.concat(
          Stream.make(first.listing),
          Stream.fromSubscription(subscription).pipe(
            Stream.filter((item) => item.seq > first.seq),
            Stream.map((item) => item.listing),
          ),
        );
      }),
    );

  const writeAddedFolders = (folders: ReadonlyArray<string>) =>
    replaceAtomically(
      sourcesFile,
      new TextEncoder().encode(`${JSON.stringify({ folders }, null, 2)}\n`),
    );

  const addFolder: DocsService["Service"]["addFolder"] = Effect.fn("DocsService.addFolder")(
    function* (input) {
      const folder = path.resolve(input.path);
      const info = yield* fs.stat(folder).pipe(Effect.option);
      if (Option.isNone(info) || info.value.type !== "Directory") {
        return yield* fail("not_found", `"${folder}" is not a folder.`);
      }
      yield* mutationLock.withPermits(1)(
        Effect.gen(function* () {
          const folders = yield* readAddedFolders;
          if (folders.includes(folder)) return;
          yield* writeAddedFolders([...folders, folder]).pipe(
            Effect.mapError(operationFailed(folder, "added")),
          );
        }),
      );
      const all = yield* sources;
      const resolved = path.resolve(folder);
      // A folder that is already a project (or Ghost's) returns that source.
      return all.find((source) => path.resolve(source.root) === resolved) ?? all.at(-1)!;
    },
  );

  const removeFolder: DocsService["Service"]["removeFolder"] = Effect.fn(
    "DocsService.removeFolder",
  )(function* (input) {
    yield* mutationLock.withPermits(1)(
      Effect.gen(function* () {
        const folders = yield* readAddedFolders;
        const ids = yield* Effect.forEach(folders, folderSourceId);
        const kept = folders.filter((_, index) => ids[index] !== input.sourceId);
        if (kept.length === folders.length) {
          return yield* fail("not_found", `"${input.sourceId}" is not an added folder.`);
        }
        yield* writeAddedFolders(kept).pipe(
          Effect.mapError(operationFailed(input.sourceId, "removed")),
        );
      }),
    );
  });

  return DocsService.of({
    docsDir,
    sources,
    streamSource,
    addFolder,
    removeFolder,
    list: Effect.map(refresh, (snapshot) => snapshot.docs),
    read,
    write,
    create,
    rename,
    delete: remove,
    restore,
    requestOpen,
    streamEvents: Stream.unwrap(
      Effect.gen(function* () {
        // Subscribe before scanning so no change between the two is lost.
        const subscription = yield* PubSub.subscribe(published);
        const snapshot = yield* refresh;
        const first: DocsEvent = listEvent(snapshot);
        return Stream.concat(
          Stream.make(first),
          Stream.fromSubscription(subscription).pipe(
            Stream.filter((item) => item.kind === "open" || item.snapshot.seq > snapshot.seq),
            Stream.map((item): DocsEvent =>
              item.kind === "open" ? item.event : listEvent(item.snapshot),
            ),
          ),
        );
      }),
    ),
  });
});

export const layer = Layer.effect(DocsService, make);

import type { Doc, DocSummary } from "@t3tools/contracts";

import { docJsonToMarkdown, markdownToDocJson } from "./docMarkdown";
import { applyEditsToSource, mergeDocText } from "./docMerge";

export const DOC_SAVE_DELAY_MS = 400;
const RETRY_DELAY_MS = 3_000;

export type DocReadResult =
  | { readonly _tag: "ok"; readonly doc: Doc }
  | { readonly _tag: "missing" }
  | { readonly _tag: "failed" };

export type DocWriteResult =
  | { readonly _tag: "ok"; readonly summary: DocSummary }
  | { readonly _tag: "conflict"; readonly current: Doc }
  | { readonly _tag: "missing" }
  | { readonly _tag: "failed" };

export type DocSyncStatus = "loading" | "ready" | "missing" | "failed";

export interface DocSyncPorts {
  readonly read: (id: string) => Promise<DocReadResult>;
  readonly write: (input: {
    readonly id: string;
    readonly contents: string;
    readonly expectedRevision: string;
  }) => Promise<DocWriteResult>;
  /** The editor's content as Markdown. */
  readonly getMarkdown: () => string;
  /** Replaces the editor's content without adding an undo step. */
  readonly applyMarkdown: (markdown: string) => void;
  readonly onStatus: (status: DocSyncStatus) => void;
  readonly onSaveFailed: (failed: boolean) => void;
  readonly setTimer: (run: () => void, delayMs: number) => () => void;
}

const LOAD_RETRY_BASE_MS = 250;
const LOAD_RETRY_MAX_MS = 5_000;
const LOAD_ATTEMPTS_BEFORE_FAILED = 5;

export const normalizeDocMarkdown = (markdown: string) =>
  docJsonToMarkdown(markdownToDocJson(markdown));

/**
 * Keeps one open doc in step with its file: saves the user's edits against the revision they
 * were based on, and merges changes made on disk (by agents) into unsaved local edits.
 */
export class DocSync {
  id: string;
  /** `markdown` is the file as the editor writes it out; `source` the file's own text. */
  private synced: {
    readonly revision: string;
    readonly markdown: string;
    readonly source: string;
  } | null = null;
  private dirty = false;
  private latestRemoteRevision: string | null = null;
  private queue: Promise<void> = Promise.resolve();
  private busy = 0;
  private cancelTimer: (() => void) | null = null;
  private cancelRetry: (() => void) | null = null;
  private loadAttempts = 0;
  private disposed = false;
  /** The editor's last Markdown once it's gone, so a late merge can still be saved. */
  private detachedMarkdown: string | null = null;

  constructor(
    id: string,
    private readonly ports: DocSyncPorts,
  ) {
    this.id = id;
  }

  get syncedRevision(): string | null {
    return this.synced?.revision ?? null;
  }

  load(): Promise<void> {
    return this.enqueue(async () => {
      this.ports.onStatus("loading");
      const result = await this.ports.read(this.id);
      if (this.disposed) return;
      if (result._tag === "failed") {
        // Usually the connection isn't up yet (a cold start straight onto a doc): try again,
        // backing off, and keep the page as it was while loading.
        this.loadAttempts += 1;
        this.ports.onStatus(
          this.loadAttempts >= LOAD_ATTEMPTS_BEFORE_FAILED ? "failed" : "loading",
        );
        const delay = Math.min(
          LOAD_RETRY_MAX_MS,
          LOAD_RETRY_BASE_MS * 2 ** (this.loadAttempts - 1),
        );
        this.cancelRetry = this.ports.setTimer(() => {
          this.cancelRetry = null;
          void this.load();
        }, delay);
        return;
      }
      this.loadAttempts = 0;
      if (result._tag !== "ok") {
        this.ports.onStatus(result._tag);
        return;
      }
      const markdown = normalizeDocMarkdown(result.doc.contents);
      this.synced = { revision: result.doc.revision, markdown, source: result.doc.contents };
      this.ports.applyMarkdown(result.doc.contents);
      this.ports.onStatus("ready");
    });
  }

  /** The user changed the editor. */
  edited(): void {
    if (this.disposed) return;
    this.dirty = true;
    this.schedule(DOC_SAVE_DELAY_MS);
  }

  flush(): Promise<void> {
    this.cancelTimer?.();
    this.cancelTimer = null;
    if (!this.dirty) return this.queue;
    return this.enqueue(() => this.save());
  }

  /** The doc's revision from the live list changed. */
  remoteRevision(revision: string): void {
    this.latestRemoteRevision = revision;
    if (this.busy === 0) void this.enqueue(() => this.pullIfChanged());
  }

  /** Keep editing under a new id (the file was renamed with the same contents). */
  follow(id: string): void {
    this.id = id;
  }

  dispose(): Promise<void> {
    this.cancelRetry?.();
    this.cancelRetry = null;
    if (this.synced !== null) this.detachedMarkdown = this.ports.getMarkdown();
    this.disposed = true;
    return this.flush();
  }

  private markdown(): string {
    return this.detachedMarkdown ?? this.ports.getMarkdown();
  }

  private schedule(delayMs: number): void {
    this.cancelTimer?.();
    this.cancelTimer = this.ports.setTimer(() => {
      this.cancelTimer = null;
      void this.enqueue(() => this.save());
    }, delayMs);
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    this.busy++;
    const run = this.queue.then(task).finally(() => {
      this.busy--;
      if (this.busy === 0) this.afterQueue();
    });
    this.queue = run.catch(() => undefined);
    return this.queue;
  }

  private afterQueue(): void {
    if (this.disposed) return;
    const remote = this.latestRemoteRevision;
    if (this.synced && remote !== null && remote !== this.synced.revision) {
      void this.enqueue(() => this.pullIfChanged());
    }
  }

  private async save(): Promise<void> {
    const synced = this.synced;
    if (!this.dirty || synced === null) return;
    this.dirty = false;
    const edited = this.markdown();
    if (edited === synced.markdown) return;
    // Only the stretches the user changed are rewritten; the rest of the file stays as it was.
    const contents = applyEditsToSource(synced.source, synced.markdown, edited);
    const result = await this.ports.write({
      id: this.id,
      contents,
      expectedRevision: synced.revision,
    });
    switch (result._tag) {
      case "ok":
        this.synced = { revision: result.summary.revision, markdown: edited, source: contents };
        this.ports.onSaveFailed(false);
        return;
      case "conflict":
        this.integrate(result.current, true);
        return;
      case "missing":
        this.dirty = true;
        this.ports.onStatus("missing");
        return;
      case "failed":
        this.dirty = true;
        this.ports.onSaveFailed(true);
        this.schedule(RETRY_DELAY_MS);
    }
  }

  private async pullIfChanged(): Promise<void> {
    const synced = this.synced;
    if (synced === null || this.latestRemoteRevision === synced.revision) return;
    const result = await this.ports.read(this.id);
    if (result._tag !== "ok") return;
    this.latestRemoteRevision = result.doc.revision;
    if (result.doc.revision === this.synced?.revision) return;
    this.integrate(result.doc, this.dirty);
  }

  /** Brings the file's current contents into the editor, merged with any unsaved edits. */
  private integrate(current: Doc, hasLocalEdits: boolean): void {
    const base = this.synced?.markdown ?? "";
    const theirs = normalizeDocMarkdown(current.contents);
    this.synced = { revision: current.revision, markdown: theirs, source: current.contents };
    const ours = this.markdown();
    const edited = hasLocalEdits || this.dirty;
    const merged = edited ? mergeDocText(base, ours, theirs) : theirs;
    if (this.detachedMarkdown !== null) this.detachedMarkdown = merged;
    else if (merged !== ours) this.ports.applyMarkdown(merged);
    // Only the user's own edits are ever written back; a clean editor never rewrites the file.
    this.dirty = edited && this.markdown() !== theirs;
    if (this.dirty) this.schedule(0);
  }
}

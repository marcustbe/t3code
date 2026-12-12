import { ThreadId, type DocsEvent } from "@t3tools/contracts";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { symlinksSupported } from "@t3tools/shared/testing/symlinks";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";
import * as DocsService from "./DocsService.ts";

const withDocs = <A, E>(
  body: Effect.Effect<
    A,
    E,
    DocsService.DocsService | FileSystem.FileSystem | Path.Path | Scope.Scope
  >,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const baseDir = yield* fs.realPath(
      yield* fs.makeTempDirectoryScoped({ prefix: "t3code-docs-" }),
    );
    return yield* body.pipe(
      Effect.provide(
        DocsService.layer.pipe(
          Layer.provideMerge(ServerConfig.layerTest(process.cwd(), baseDir)),
          Layer.provideMerge(NodeCrypto.layer),
        ),
      ),
    );
  });

const failureOf = <A, R>(effect: Effect.Effect<A, { readonly failure: string }, R>) =>
  effect.pipe(
    Effect.flip,
    Effect.map((error) => error.failure),
  );

it.layer(NodeServices.layer)("DocsService", (it) => {
  it.effect("refuses a stale write and returns the doc as it is on disk", () =>
    withDocs(
      Effect.gen(function* () {
        const docs = yield* DocsService.DocsService;
        const created = yield* docs.create({ title: "Plan", contents: "one" });
        const saved = yield* docs.write({
          id: created.id,
          contents: "two",
          expectedRevision: created.revision,
        });
        assert.notEqual(saved.revision, created.revision);

        const error = yield* Effect.flip(
          docs.write({ id: created.id, contents: "three", expectedRevision: created.revision }),
        );
        assert.equal(error.failure, "conflict");
        assert.equal(error.current?.contents, "two");
        assert.equal(error.current?.revision, saved.revision);
        assert.equal((yield* docs.read({ id: created.id })).contents, "two");
        assert.equal(
          yield* failureOf(docs.write({ id: "Missing.md", contents: "", expectedRevision: "x" })),
          "not_found",
        );
      }),
    ),
  );

  it.effect("lists, edits, trashes and restores docs in an added folder", () =>
    withDocs(
      Effect.gen(function* () {
        const docs = yield* DocsService.DocsService;
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const vault = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "t3code-vault-" }),
        );
        yield* fs.makeDirectory(path.join(vault, "Notes", ".obsidian"), { recursive: true });
        yield* fs.writeFileString(path.join(vault, "Notes", "Idea.md"), "* [[Link]]  \n");
        yield* fs.writeFileString(path.join(vault, "Notes", ".obsidian", "x.md"), "hidden");

        const source = yield* docs.addFolder({ path: vault });
        assert.equal(source.kind, "folder");
        assert.deepEqual(
          (yield* docs.sources).map((entry) => entry.kind),
          ["ghost", "folder"],
        );
        // Adding it again keeps one entry.
        assert.equal((yield* docs.addFolder({ path: vault })).id, source.id);
        assert.equal((yield* docs.sources).length, 2);

        const listing = yield* Stream.runHead(docs.streamSource({ sourceId: source.id }));
        const id = `@${source.id}/Notes/Idea.md`;
        assert.deepEqual(
          listing
            .pipe((option) => (option._tag === "Some" ? option.value.docs : []))
            .map((doc) => doc.id),
          [id],
        );

        const read = yield* docs.read({ id });
        assert.equal(read.contents, "* [[Link]]  \n");
        yield* docs.write({ id, contents: "edited", expectedRevision: read.revision });
        assert.equal(yield* fs.readFileString(path.join(vault, "Notes", "Idea.md")), "edited");

        const created = yield* docs.create({ title: "Next", folder: `@${source.id}/Notes` });
        assert.equal(created.id, `@${source.id}/Notes/Next.md`);

        const trashed = yield* docs.delete({ id });
        assert.isFalse(yield* fs.exists(path.join(vault, "Notes", "Idea.md")));
        const restored = yield* docs.restore({ trashedId: trashed.trashedId });
        assert.equal(restored.id, id);
        assert.equal(yield* fs.readFileString(path.join(vault, "Notes", "Idea.md")), "edited");

        const opened = yield* docs.requestOpen({ path: path.join(vault, "Notes", "Next.md") });
        assert.equal(opened.id, created.id);
        assert.equal(
          yield* failureOf(docs.read({ id: `@${source.id}/../outside.md` })),
          "invalid_id",
        );

        yield* docs.removeFolder({ sourceId: source.id });
        assert.equal((yield* docs.sources).length, 1);
        assert.equal(yield* failureOf(docs.read({ id })), "not_found");
      }),
    ),
  );

  it.effect("gives created docs safe, unique file names", () =>
    withDocs(
      Effect.gen(function* () {
        const docs = yield* DocsService.DocsService;
        assert.equal((yield* docs.create({ title: "Plan" })).id, "Plan.md");
        assert.equal((yield* docs.create({ title: "Plan.md" })).id, "Plan 2.md");
        assert.equal((yield* docs.create({ title: "../a/b:c?" })).id, "a b c.md");
        assert.equal((yield* docs.create({})).id, "Untitled.md");
        assert.deepEqual((yield* docs.list).map((doc) => doc.title).toSorted(), [
          "Plan",
          "Plan 2",
          "Untitled",
          "a b c",
        ]);
      }),
    ),
  );

  it.effect("refuses a rename onto another doc but allows a case-only rename", () =>
    withDocs(
      Effect.gen(function* () {
        const docs = yield* DocsService.DocsService;
        const plan = yield* docs.create({ title: "plan" });
        yield* docs.create({ title: "Notes" });
        assert.equal(
          yield* failureOf(docs.rename({ id: plan.id, title: "Notes" })),
          "already_exists",
        );
        const renamed = yield* docs.rename({ id: plan.id, title: "Plan" });
        assert.equal(renamed.id, "Plan.md");
        assert.deepEqual((yield* docs.list).map((doc) => doc.id).toSorted(), [
          "Notes.md",
          "Plan.md",
        ]);
      }),
    ),
  );

  it.effect("restores a deleted doc beside one that took its name", () =>
    withDocs(
      Effect.gen(function* () {
        const docs = yield* DocsService.DocsService;
        const plan = yield* docs.create({ title: "Plan", contents: "first" });
        const { trashedId } = yield* docs.delete({ id: plan.id });
        assert.isTrue(trashedId.startsWith(".trash/"));
        assert.deepEqual(yield* docs.list, []);

        yield* docs.create({ title: "Plan", contents: "second" });
        const restored = yield* docs.restore({ trashedId });
        assert.equal(restored.id, "Plan 2.md");
        assert.equal((yield* docs.read({ id: "Plan 2.md" })).contents, "first");
        assert.equal(yield* failureOf(docs.restore({ trashedId })), "not_found");
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        assert.deepEqual(yield* fs.readDirectory(path.join(docs.docsDir, ".trash")), []);
        assert.equal(yield* failureOf(docs.restore({ trashedId: "../Plan.md" })), "invalid_id");
      }),
    ),
  );

  it.effect("refuses ids that leave or hide in the docs folder", () =>
    withDocs(
      Effect.gen(function* () {
        const docs = yield* DocsService.DocsService;
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        for (const id of [
          "../outside.md",
          "/etc/outside.md",
          ".trash/x.md",
          "a/../b.md",
          "a.txt",
        ]) {
          assert.equal(yield* failureOf(docs.read({ id })), "invalid_id", id);
        }
        if (symlinksSupported) {
          const outside = yield* fs.makeTempDirectoryScoped({ prefix: "t3code-docs-outside-" });
          yield* fs.writeFileString(path.join(outside, "secret.md"), "secret");
          yield* fs.symlink(outside, path.join(docs.docsDir, "linked"));
          assert.equal(yield* failureOf(docs.read({ id: "linked/secret.md" })), "invalid_id");
          assert.deepEqual(yield* docs.list, []);
        }
      }),
    ),
  );
});

// Live: the event comes from the real folder watcher, whose debounce runs on the wall clock.
it.live("streams a new snapshot when a doc changes on disk, and open requests", () =>
  withDocs(
    Effect.gen(function* () {
      const docs = yield* DocsService.DocsService;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const created = yield* docs.create({ title: "Draft", contents: "one" });
      const events = yield* Queue.unbounded<DocsEvent>();
      yield* Stream.runForEach(docs.streamEvents, (event) => Queue.offer(events, event)).pipe(
        Effect.forkScoped,
      );
      const first = yield* Queue.take(events);
      assert.equal(first.type === "docs" && first.docs[0]?.revision, created.revision);

      yield* fs.writeFileString(path.join(docs.docsDir, "Draft.md"), "edited by an agent");
      const expected = (yield* docs.read({ id: created.id })).revision;
      let latest = yield* Queue.take(events);
      while (latest.type !== "docs" || latest.docs[0]?.revision !== expected) {
        latest = yield* Queue.take(events);
      }

      const threadId = ThreadId.make("thread:docs");
      const opened = yield* docs.requestOpen({
        path: path.join(docs.docsDir, "Draft.md"),
        threadId,
      });
      assert.equal(opened.id, "Draft.md");
      let open = yield* Queue.take(events);
      while (open.type !== "open") open = yield* Queue.take(events);
      assert.deepInclude(open, { id: "Draft.md", threadId });
      assert.equal(
        yield* failureOf(docs.requestOpen({ path: "Missing.md", threadId })),
        "not_found",
      );
    }),
  ).pipe(Effect.provide(NodeServices.layer)),
);

it.live("shares one folder listing between subscribers and ignores code edits", () =>
  withDocs(
    Effect.gen(function* () {
      const docs = yield* DocsService.DocsService;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const vault = yield* fs.realPath(
        yield* fs.makeTempDirectoryScoped({ prefix: "t3code-shared-" }),
      );
      yield* fs.writeFileString(path.join(vault, "One.md"), "one");
      const source = yield* docs.addFolder({ path: vault });
      const listings = (label: string) =>
        Effect.gen(function* () {
          const queue = yield* Queue.unbounded<ReadonlyArray<string>>();
          yield* Stream.runForEach(docs.streamSource({ sourceId: source.id }), (listing) =>
            Queue.offer(
              queue,
              listing.docs.map((doc) => doc.id),
            ),
          ).pipe(Effect.forkScoped);
          return { label, queue };
        });
      const a = yield* listings("a");
      const b = yield* listings("b");
      const one = `@${source.id}/One.md`;
      const two = `@${source.id}/Two.md`;
      assert.deepEqual(yield* Queue.take(a.queue), [one]);
      assert.deepEqual(yield* Queue.take(b.queue), [one]);

      // A code edit lists nothing new; the doc written after it reaches both subscribers.
      yield* fs.writeFileString(path.join(vault, "script.ts"), "export {}");
      yield* fs.writeFileString(path.join(vault, "Two.md"), "two");
      for (const subscriber of [a, b]) {
        const next = yield* Queue.take(subscriber.queue);
        assert.deepEqual([...next].sort(), [one, two]);
      }
    }),
  ).pipe(Effect.provide(NodeServices.layer)),
);

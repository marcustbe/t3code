import { useAtomValue } from "@effect/atom-react";
import { type DocsSource, type DocSummary, type EnvironmentId } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { ChevronRightIcon, EllipsisIcon, FolderPlusIcon, PlusIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { useLocalStorage, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import { readLocalApi } from "~/localApi";
import { cn } from "~/lib/utils";
import { docAbsolutePath, docFolderId, docsEnvironment, docSourceId } from "~/state/docs";
import { useAtomCommand } from "~/state/use-atom-command";
import { useEnvironmentQuery } from "~/state/query";

import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { useDocOutline } from "./docOutline";
import { DocsSourceIcon, docsSourceLabel } from "./DocsSourceIcon";
import {
  buildDocsTree,
  docAncestorKeys,
  type DocsTreeNode,
  folderTreeKey,
  sourceTreeKey,
} from "./docsTree.logic";
import { useDocActions } from "./useDocActions";

const TREE_STATE_KEY = "ghost.docs.tree";
const TreeState = Schema.Struct({
  open: Schema.Array(Schema.String),
  closed: Schema.Array(Schema.String),
});
const EMPTY_TREE_STATE = { open: [], closed: [] } satisfies typeof TreeState.Type;

/** Opens these source and folder rows, so the tree shows them the next time it renders. */
export function revealInDocsTree(keys: ReadonlyArray<string>) {
  writeLocalStorageValue(
    TREE_STATE_KEY,
    (state) => ({
      open: [...state.open.filter((key) => !keys.includes(key)), ...keys],
      closed: state.closed.filter((key) => !keys.includes(key)),
    }),
    EMPTY_TREE_STATE,
    TreeState,
  );
}

const ROW =
  "group/docs-row relative flex h-7 w-full min-w-0 cursor-pointer items-center gap-1 rounded-lg pe-1 text-start text-sm outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70";
const INDENT_PX = 12;

/** The Docs tree (page and right panel): Ghost's docs, every project and added folders, down to the open note's headings. */
export function DocsSidebar(props: {
  environmentId: EnvironmentId;
  currentDocId: string | null;
  onOpenDoc: (id: string) => void;
}) {
  const gt = useGT();
  const sourcesQuery = useEnvironmentQuery(docsEnvironment.sources(props.environmentId));
  const sources = sourcesQuery.data?.sources ?? [];
  const [treeState, setTreeState] = useLocalStorage(TREE_STATE_KEY, EMPTY_TREE_STATE, TreeState);
  const addFolder = useAtomCommand(docsEnvironment.addFolder, { reportFailure: true });
  const removeFolder = useAtomCommand(docsEnvironment.removeFolder, { reportFailure: true });
  const [typingPath, setTypingPath] = useState(false);

  const ancestors = new Set(
    props.currentDocId ? docAncestorKeys(docSourceId(props.currentDocId), props.currentDocId) : [],
  );
  const isOpen = (key: string) =>
    (treeState.open.includes(key) || ancestors.has(key)) && !treeState.closed.includes(key);
  const toggle = (key: string) => {
    const open = isOpen(key);
    setTreeState({
      open: open
        ? treeState.open.filter((entry) => entry !== key)
        : [...treeState.open.filter((entry) => entry !== key), key],
      closed: open
        ? [...treeState.closed.filter((entry) => entry !== key), key]
        : treeState.closed.filter((entry) => entry !== key),
    });
  };

  const openDoc = props.onOpenDoc;

  const addFolderAtPath = async (path: string) => {
    const result = await addFolder({ environmentId: props.environmentId, input: { path } });
    if (result._tag !== "Success") return;
    sourcesQuery.refresh();
    setTreeState({
      open: [...treeState.open, sourceTreeKey(result.value.id)],
      closed: treeState.closed.filter((entry) => entry !== sourceTreeKey(result.value.id)),
    });
  };
  const pickFolder = async () => {
    const api = readLocalApi();
    if (!window.desktopBridge || !api) {
      setTypingPath(true);
      return;
    }
    const picked = await api.dialogs.pickFolder().catch(() => null);
    if (picked) await addFolderAtPath(picked);
  };

  return (
    <nav aria-label={gt("Docs")} data-docs-sidebar="" className="flex flex-col gap-px text-sm">
      {sources.map((source) => (
        <SourceSection
          key={source.id}
          environmentId={props.environmentId}
          source={source}
          currentDocId={props.currentDocId}
          open={isOpen(sourceTreeKey(source.id))}
          isOpen={isOpen}
          onToggle={toggle}
          onOpenDoc={openDoc}
          onRemove={
            source.kind === "folder"
              ? () =>
                  void removeFolder({
                    environmentId: props.environmentId,
                    input: { sourceId: source.id },
                  }).then(() => sourcesQuery.refresh())
              : undefined
          }
        />
      ))}
      {typingPath ? (
        <input
          autoFocus
          className="mt-1 h-7 w-full rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
          placeholder={gt("Folder path on this machine")}
          aria-label={gt("Folder path")}
          onKeyDown={(event) => {
            if (event.key === "Escape") setTypingPath(false);
            if (event.key !== "Enter") return;
            const path = event.currentTarget.value.trim();
            setTypingPath(false);
            if (path) void addFolderAtPath(path);
          }}
          onBlur={() => setTypingPath(false)}
        />
      ) : (
        <button
          type="button"
          className={cn(ROW, "mt-1 ps-2 text-muted-foreground hover:text-foreground")}
          onClick={() => void pickFolder()}
        >
          <FolderPlusIcon className="size-3.5 shrink-0" />
          <span className="ms-1 truncate">
            <T>Add folder…</T>
          </span>
        </button>
      )}
    </nav>
  );
}

function SourceSection(props: {
  environmentId: EnvironmentId;
  source: DocsSource;
  currentDocId: string | null;
  open: boolean;
  isOpen: (key: string) => boolean;
  onToggle: (key: string) => void;
  onOpenDoc: (id: string) => void;
  onRemove: (() => void) | undefined;
}) {
  const gt = useGT();
  const { createDoc } = useDocActions(props.environmentId);
  const newNote = async (folder: string) => {
    const id = await createDoc(docFolderId(props.source.id, folder));
    if (id) props.onOpenDoc(id);
  };
  return (
    <div className="flex flex-col gap-px">
      <TreeRow
        depth={0}
        open={props.open}
        onToggle={() => props.onToggle(sourceTreeKey(props.source.id))}
        label={docsSourceLabel(props.source)}
        icon={<DocsSourceIcon environmentId={props.environmentId} source={props.source} />}
        strong
        menu={
          <>
            <MenuItem onClick={() => void newNote("")}>
              <T>New note</T>
            </MenuItem>
            <MenuItem onClick={() => void navigator.clipboard?.writeText(props.source.root)}>
              <T>Copy path</T>
            </MenuItem>
            {props.onRemove ? (
              <>
                <MenuSeparator />
                <MenuItem variant="destructive" onClick={props.onRemove}>
                  <T>Remove from Docs</T>
                </MenuItem>
              </>
            ) : null}
          </>
        }
        menuLabel={gt("Folder actions")}
      />
      {props.open ? (
        <SourceChildren {...props} onNewNote={(folder) => void newNote(folder)} />
      ) : null}
    </div>
  );
}

function SourceChildren(props: {
  environmentId: EnvironmentId;
  source: DocsSource;
  currentDocId: string | null;
  isOpen: (key: string) => boolean;
  onToggle: (key: string) => void;
  onOpenDoc: (id: string) => void;
  onNewNote: (folder: string) => void;
}) {
  const listing = useAtomValue(docsEnvironment.sourceListing(props.environmentId, props.source.id));
  if (!AsyncResult.isSuccess(listing)) {
    return AsyncResult.isFailure(listing) ? (
      <p className="py-1 ps-7 text-xs text-muted-foreground">
        <T>Can't read this folder.</T>
      </p>
    ) : null;
  }
  const tree = buildDocsTree(listing.value.docs);
  if (tree.length === 0) {
    return (
      <button
        type="button"
        className={cn(ROW, "text-muted-foreground hover:text-foreground")}
        style={{ paddingInlineStart: 8 + INDENT_PX }}
        onClick={() => props.onNewNote("")}
      >
        <PlusIcon className="size-3.5 shrink-0" />
        <span className="ms-1 truncate">
          <T>New note</T>
        </span>
      </button>
    );
  }
  return <TreeNodes nodes={tree} depth={1} {...props} />;
}

function TreeNodes(props: {
  nodes: ReadonlyArray<DocsTreeNode>;
  depth: number;
  environmentId: EnvironmentId;
  source: DocsSource;
  currentDocId: string | null;
  isOpen: (key: string) => boolean;
  onToggle: (key: string) => void;
  onOpenDoc: (id: string) => void;
  onNewNote: (folder: string) => void;
}) {
  const gt = useGT();
  return props.nodes.map((node) => {
    if (node.kind === "folder") {
      const key = folderTreeKey(props.source.id, node.path);
      const open = props.isOpen(key);
      return (
        <div key={key} className="flex flex-col gap-px">
          <TreeRow
            depth={props.depth}
            open={open}
            onToggle={() => props.onToggle(key)}
            label={node.name}
            menu={
              <>
                <MenuItem onClick={() => props.onNewNote(node.path)}>
                  <T>New note</T>
                </MenuItem>
                <MenuItem
                  onClick={() =>
                    void navigator.clipboard?.writeText(
                      `${props.source.root.replace(/[\\/]+$/, "")}/${node.path}`,
                    )
                  }
                >
                  <T>Copy path</T>
                </MenuItem>
              </>
            }
            menuLabel={gt("Folder actions")}
          />
          {open ? <TreeNodes {...props} nodes={node.children} depth={props.depth + 1} /> : null}
        </div>
      );
    }
    return (
      <NoteRow
        key={node.doc.id}
        doc={node.doc}
        depth={props.depth}
        environmentId={props.environmentId}
        source={props.source}
        current={node.doc.id === props.currentDocId}
        onOpen={() => props.onOpenDoc(node.doc.id)}
      />
    );
  });
}

function TreeRow(props: {
  depth: number;
  open: boolean;
  onToggle: () => void;
  label: string;
  /** Sits between the chevron and the label (a source's project icon or emoji). */
  icon?: ReactNode;
  strong?: boolean;
  menu: ReactNode;
  menuLabel: string;
}) {
  return (
    <div className={ROW} style={{ paddingInlineStart: 4 + props.depth * INDENT_PX }}>
      <button
        type="button"
        aria-expanded={props.open}
        onClick={props.onToggle}
        className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-1 text-start outline-none"
      >
        <ChevronRightIcon
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform duration-100 group-hover/docs-row:text-foreground",
            props.open && "rotate-90",
          )}
        />
        {props.icon ? (
          <span className="mx-0.5 flex shrink-0 items-center">{props.icon}</span>
        ) : null}
        <span
          className={cn(
            "min-w-0 flex-1 truncate",
            props.strong ? "font-medium text-foreground" : "text-foreground/80",
          )}
        >
          {props.label}
        </span>
      </button>
      <RowMenu label={props.menuLabel}>{props.menu}</RowMenu>
    </div>
  );
}

function NoteRow(props: {
  doc: DocSummary;
  depth: number;
  environmentId: EnvironmentId;
  source: DocsSource;
  current: boolean;
  onOpen: () => void;
}) {
  const gt = useGT();
  const { deleteDoc } = useDocActions(props.environmentId);
  return (
    <>
      <div
        className={cn(
          ROW,
          props.current && "bg-sidebar-row-selected hover:bg-sidebar-row-selected",
        )}
        style={{ paddingInlineStart: 4 + props.depth * INDENT_PX + 18 }}
      >
        <button
          type="button"
          onClick={props.onOpen}
          aria-current={props.current ? "page" : undefined}
          className={cn(
            "flex h-full min-w-0 flex-1 cursor-pointer items-center truncate text-start outline-none",
            props.current ? "text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <span className="truncate">{props.doc.title}</span>
        </button>
        <RowMenu label={gt("Doc actions")}>
          <MenuItem onClick={props.onOpen}>
            <T>Open</T>
          </MenuItem>
          <MenuItem
            onClick={() =>
              void navigator.clipboard?.writeText(docAbsolutePath(props.source, props.doc.id))
            }
          >
            <T>Copy path</T>
          </MenuItem>
          <MenuSeparator />
          <MenuItem variant="destructive" onClick={() => void deleteDoc(props.doc)}>
            <T>Delete</T>
          </MenuItem>
        </RowMenu>
      </div>
      {props.current ? <NoteOutline docId={props.doc.id} depth={props.depth} /> : null}
    </>
  );
}

/** The open note's headings, with a bar on the one being read. */
function NoteOutline(props: { docId: string; depth: number }) {
  const outline = useDocOutline(props.docId);
  if (!outline || outline.headings.length === 0) return null;
  const minLevel = Math.min(...outline.headings.map((heading) => heading.level));
  const seen = new Map<string, number>();
  const keys = outline.headings.map((heading) => {
    const count = (seen.get(heading.text) ?? 0) + 1;
    seen.set(heading.text, count);
    return `${heading.text}\u0000${count}`;
  });
  return (
    <ol
      className="my-0.5 flex flex-col border-s border-border"
      style={{ marginInlineStart: 4 + props.depth * INDENT_PX + 22 }}
    >
      {outline.headings.map((heading, index) => (
        <li key={keys[index]} className="relative">
          {index === outline.active ? (
            <span
              aria-hidden
              className="absolute inset-y-1 -start-px w-0.5 rounded-full bg-foreground"
            />
          ) : null}
          <button
            type="button"
            onClick={() => outline.scrollTo(index)}
            className={cn(
              "flex h-7 w-full min-w-0 cursor-pointer items-center truncate rounded-md pe-1 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
              index === outline.active
                ? "font-medium text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
            style={{ paddingInlineStart: 12 + (heading.level - minLevel) * 12 }}
          >
            <span className="truncate">{heading.text || " "}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

function RowMenu(props: { label: string; children: ReactNode }) {
  return (
    <span className="flex opacity-0 group-hover/docs-row:opacity-100 focus-within:opacity-100 has-data-popup-open:opacity-100">
      <Menu>
        <MenuTrigger
          render={<Button size="icon-xs" variant="ghost-meta" aria-label={props.label} />}
        >
          <EllipsisIcon />
        </MenuTrigger>
        <MenuPopup align="end">{props.children}</MenuPopup>
      </Menu>
    </span>
  );
}

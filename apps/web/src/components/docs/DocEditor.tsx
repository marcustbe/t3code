import { RegistryContext } from "@effect/atom-react";
import {
  type AtomCommandResult,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  DocsError,
  type DocsFailure,
  type EnvironmentId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import type { Editor } from "@tiptap/core";
import * as Schema from "effect/Schema";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { T, msg, useGT, useMessages } from "gt-react";
import {
  CodeIcon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  ListIcon,
  ListOrderedIcon,
  ListTodoIcon,
  MinusIcon,
  QuoteIcon,
  TextIcon,
} from "lucide-react";
import {
  type ReactNode,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { useOpenLink } from "~/browser/useOpenLink";
import { observeResize } from "~/lib/observeResize";
import { docsEnvironment, docSiblingsAtomFor, useDocSummary } from "~/state/docs";

import { toastManager } from "../ui/toast";
import {
  DOC_EXIT_TOP_EVENT,
  DOC_EXTENSIONS,
  DOC_EXTERNAL_CHANGE,
  filterSlashItems,
  runSlashCommand,
  type SlashCommandId,
  type SlashMenuState,
  slashMenuKey,
  wrapIndex,
} from "./docEditorExtensions";
import { DocQuoteToolbar } from "./DocQuoteToolbar";
import { docJsonToMarkdown, markdownToDocJson, RAW_MARKDOWN_NODE } from "./docMarkdown";
import { clearDocOutline, publishDocOutline } from "./docOutline";
import { DocSync, type DocReadResult, type DocSyncStatus, type DocWriteResult } from "./docSync";
import "./DocEditor.css";

export interface DocEditorProps {
  readonly environmentId: EnvironmentId;
  readonly docId: string;
  readonly variant: "page" | "panel";
  readonly onRenamed?: (newId: string) => void;
  readonly onDeleted?: () => void;
  /** A `[[Note]]` link was clicked; gets the note's name. */
  readonly onOpenWikiLink?: (target: string) => void;
  /** The chat whose side panel shows this doc, which its quotes go to. */
  readonly quoteThreadRef?: ScopedThreadRef | null;
}

/** A Notion-style editor for one Markdown doc, kept in sync with the file on disk. */
export function DocEditor(props: DocEditorProps) {
  return <DocEditorSession key={`${props.environmentId}:${props.docId}`} {...props} />;
}

const isDocsError = Schema.is(DocsError);

function docsFailure(result: AtomCommandResult<unknown, unknown>): {
  failure: DocsFailure | null;
  error: DocsError | null;
} {
  if (result._tag === "Success") return { failure: null, error: null };
  const error = squashAtomCommandFailure(result);
  return isDocsError(error) ? { failure: error.failure, error } : { failure: null, error: null };
}

function titleFromId(id: string): string {
  return (id.split("/").at(-1) ?? id).replace(/\.md$/i, "");
}

/** Swaps in new content as one non-undoable step that touches only what changed. */
function replaceEditorMarkdown(editor: Editor, markdown: string): void {
  let next;
  try {
    next = editor.schema.nodeFromJSON(markdownToDocJson(markdown));
    next.check();
  } catch {
    // Content the schema can't hold still has to stay visible and savable.
    next = editor.schema.nodeFromJSON({
      type: "doc",
      content: [{ type: RAW_MARKDOWN_NODE, content: [{ type: "text", text: markdown }] }],
    });
  }
  const current = editor.state.doc;
  const start = current.content.findDiffStart(next.content);
  if (start === null) return;
  const end = current.content.findDiffEnd(next.content);
  let endA = end?.a ?? current.content.size;
  let endB = end?.b ?? next.content.size;
  const overlap = start - Math.min(endA, endB);
  if (overlap > 0) {
    endA += overlap;
    endB += overlap;
  }
  editor.view.dispatch(
    editor.state.tr
      .replace(start, endA, next.slice(start, endB))
      .setMeta("addToHistory", false)
      .setMeta(DOC_EXTERNAL_CHANGE, true),
  );
}

function DocEditorSession({
  environmentId,
  docId,
  variant,
  onRenamed,
  onDeleted,
  onOpenWikiLink,
  quoteThreadRef = null,
}: DocEditorProps) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const openLink = useOpenLink(null);
  const [currentId, setCurrentId] = useState(docId);
  const [status, setStatus] = useState<DocSyncStatus>("loading");
  const [saveFailed, setSaveFailed] = useState(false);
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const syncRef = useRef<DocSync | null>(null);
  const renamingRef = useRef(false);
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const [surface, setSurface] = useState<HTMLDivElement | null>(null);
  const summary = useDocSummary(environmentId, currentId);
  const title = summary?.title ?? titleFromId(currentId);

  // Stable options: Tiptap re-applies changed options on every render.
  const [editorOptions] = useState(() => ({
    extensions: DOC_EXTENSIONS,
    editorProps: {
      attributes: {
        class:
          "doc-editor-body chat-markdown composer-tiptap text-chat leading-relaxed text-foreground",
        "aria-label": gt("Doc"),
      },
    },
  }));
  const editor = useEditor(editorOptions);

  const followRename = useEffectEvent((newId: string) => {
    setCurrentId(newId);
    onRenamed?.(newId);
  });
  const reportDeleted = useEffectEvent(() => {
    onDeleted?.();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Binds the editor to the file: load, autosave, live list, page hide.
  useEffect(() => {
    if (!editor) return;
    editor.setEditable(false, false);
    const sync = new DocSync(docId, {
      read: async (id): Promise<DocReadResult> => {
        const result = await runAtomCommand(
          registry,
          docsEnvironment.read,
          { environmentId, input: { id } },
          { reportFailure: false },
        );
        if (result._tag === "Success") return { _tag: "ok", doc: result.value };
        return docsFailure(result).failure === "not_found"
          ? { _tag: "missing" }
          : { _tag: "failed" };
      },
      write: async (input): Promise<DocWriteResult> => {
        const result = await runAtomCommand(
          registry,
          docsEnvironment.write,
          { environmentId, input },
          { reportFailure: false },
        );
        if (result._tag === "Success") return { _tag: "ok", summary: result.value };
        const { failure, error } = docsFailure(result);
        if (failure === "conflict" && error?.current)
          return { _tag: "conflict", current: error.current };
        if (failure === "not_found") return { _tag: "missing" };
        console.error(result.cause);
        return { _tag: "failed" };
      },
      getMarkdown: () => docJsonToMarkdown(editor.getJSON()),
      applyMarkdown: (markdown) => replaceEditorMarkdown(editor, markdown),
      onStatus: (next) => {
        setStatus(next);
        editor.setEditable(next === "ready", false);
      },
      onSaveFailed: setSaveFailed,
      setTimer: (run, delayMs) => {
        const timer = window.setTimeout(run, delayMs);
        return () => window.clearTimeout(timer);
      },
    });
    syncRef.current = sync;
    void sync.load();

    const onUpdate = ({ transaction }: { transaction: { getMeta: (key: string) => unknown } }) => {
      if (!transaction.getMeta(DOC_EXTERNAL_CHANGE)) sync.edited();
    };
    const flush = () => void sync.flush();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    editor.on("update", onUpdate);
    editor.on("blur", flush);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);

    let seen = false;
    let knownIds = new Set<string>();
    const stopList = registry.subscribe(
      docSiblingsAtomFor(environmentId, docId),
      (docs) => {
        if (docs === null) return;
        const previousIds = knownIds;
        knownIds = new Set(docs.map((doc) => doc.id));
        const mine = docs.find((doc) => doc.id === sync.id);
        if (mine) {
          seen = true;
          sync.remoteRevision(mine.revision);
          return;
        }
        if (!seen || renamingRef.current) return;
        seen = false;
        // Same contents under a new name is a rename; anything else means the file is gone.
        const renamed = docs.find(
          (doc) => !previousIds.has(doc.id) && doc.revision === sync.syncedRevision,
        );
        if (renamed) {
          sync.follow(renamed.id);
          seen = true;
          followRename(renamed.id);
          return;
        }
        setStatus("missing");
        editor.setEditable(false, false);
        reportDeleted();
      },
      { immediate: true },
    );

    return () => {
      stopList();
      editor.off("update", onUpdate);
      editor.off("blur", flush);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
      syncRef.current = null;
      void sync.dispose();
    };
  }, [editor, environmentId, docId, registry]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Feeds the Docs sidebar's outline from the editor's headings and the page's scroll position.
  useEffect(() => {
    if (!editor || variant !== "page") return;
    const scroller = surfaceRef.current?.closest<HTMLElement>("[data-doc-sheet]") ?? null;
    const headings = () =>
      Array.from(
        editor.view.dom.querySelectorAll<HTMLElement>(":scope > h1, :scope > h2, :scope > h3"),
      );
    let frame = 0;
    const publish = () => {
      frame = 0;
      const elements = headings();
      const line = (scroller?.getBoundingClientRect().top ?? 0) + 96;
      let active = -1;
      elements.forEach((element, index) => {
        if (element.getBoundingClientRect().top <= line) active = index;
      });
      publishDocOutline({
        docId: currentId,
        headings: elements.map((element) => ({
          text: element.textContent ?? "",
          level: Number(element.tagName.slice(1)),
        })),
        active,
        scrollTo: (index) => headings()[index]?.scrollIntoView({ block: "start" }),
      });
    };
    const schedule = () => {
      if (frame === 0) frame = window.requestAnimationFrame(publish);
    };
    editor.on("update", schedule);
    scroller?.addEventListener("scroll", schedule, { passive: true });
    schedule();
    return () => {
      editor.off("update", schedule);
      scroller?.removeEventListener("scroll", schedule);
      window.cancelAnimationFrame(frame);
      clearDocOutline(currentId);
    };
  }, [editor, variant, currentId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Listens for the editor's own DOM event when the caret leaves the top of the doc (on the surface: Tiptap mounts its view after this render).
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const focusTitle = () => {
      const input = titleRef.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    };
    surface.addEventListener(DOC_EXIT_TOP_EVENT, focusTitle);
    return () => surface.removeEventListener(DOC_EXIT_TOP_EVENT, focusTitle);
  }, []);

  const commitTitle = async () => {
    const draft = titleDraft;
    const sync = syncRef.current;
    if (draft === null || renamingRef.current) return;
    const next = draft.trim();
    if (!next || next === title || !sync) {
      setTitleDraft(null);
      return;
    }
    renamingRef.current = true;
    try {
      await sync.flush();
      const result = await runAtomCommand(
        registry,
        docsEnvironment.rename,
        { environmentId, input: { id: sync.id, title: next } },
        { reportFailure: false },
      );
      if (result._tag === "Success") {
        sync.follow(result.value.id);
        setCurrentId(result.value.id);
        onRenamed?.(result.value.id);
      } else {
        const { failure, error } = docsFailure(result);
        toastManager.add({
          type: "error",
          title:
            failure === "already_exists"
              ? gt("A doc with that name already exists")
              : gt("Could not rename the doc"),
          ...(error?.message ? { description: error.message } : {}),
        });
      }
    } catch (error) {
      renamingRef.current = false;
      setTitleDraft(null);
      throw error;
    }
    renamingRef.current = false;
    setTitleDraft(null);
  };

  const openClickedLink = (event: React.MouseEvent) => {
    if (event.button !== 0 || !(event.target instanceof Element)) return;
    const wikiLink = event.target.closest("[data-wikilink]")?.getAttribute("data-wikilink");
    if (wikiLink && onOpenWikiLink && window.getSelection()?.isCollapsed) {
      event.preventDefault();
      onOpenWikiLink(wikiLink);
      return;
    }
    const anchor = event.target.closest(".doc-editor-body a[href]");
    const href = anchor?.getAttribute("href");
    if (!href || !/^(https?:|mailto:)/i.test(href)) return;
    if (!window.getSelection()?.isCollapsed) return;
    event.preventDefault();
    openLink(href, { event }).catch((error: unknown) => console.error(error));
  };

  const focusBodyBelow = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || !editor?.isEditable) return;
    event.preventDefault();
    editor.commands.focus("end");
  };

  if (status === "missing") {
    return (
      <div data-doc-editor={variant}>
        <div data-doc-editor-missing="">
          <T>This doc was moved or deleted.</T>
        </div>
      </div>
    );
  }

  return (
    <div data-doc-editor={variant}>
      <div data-doc-editor-column="">
        <div data-doc-editor-title-row="">
          {/* A textarea so a long title wraps instead of being cut off; it stays one paragraph. */}
          <textarea
            ref={titleRef}
            data-doc-editor-title=""
            rows={1}
            value={titleDraft ?? title}
            placeholder={gt("Untitled")}
            aria-label={gt("Doc title")}
            onChange={(event) => setTitleDraft(event.target.value.replace(/\s*[\r\n]+\s*/g, " "))}
            onBlur={() => void commitTitle()}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              // ArrowDown walks the title's wrapped lines first, then leaves from its end.
              const field = event.currentTarget;
              const oneLine =
                field.scrollHeight < parseFloat(getComputedStyle(field).lineHeight) * 1.5;
              const leaves = oneLine || field.selectionEnd === field.value.length;
              if (event.key === "Enter" || (event.key === "ArrowDown" && leaves)) {
                event.preventDefault();
                if (event.key === "Enter") void commitTitle();
                editor?.commands.focus("start");
              } else if (event.key === "Escape") {
                setTitleDraft(null);
                event.currentTarget.blur();
              }
            }}
          />
          {status === "failed" ? (
            <span data-doc-editor-save-state="">
              <T>Can't reach the doc. Retrying…</T>
            </span>
          ) : saveFailed ? (
            <span data-doc-editor-save-state="">
              <T>Not saved</T>
            </span>
          ) : null}
        </div>
        <div
          ref={(element) => {
            surfaceRef.current = element;
            setSurface(element);
          }}
          data-doc-editor-surface=""
          data-loading={status === "loading" || status === "failed" ? "" : undefined}
          onClick={openClickedLink}
          onMouseDown={focusBodyBelow}
        >
          <EditorContent editor={editor} />
          {editor ? <DocSlashMenu editor={editor} /> : null}
          {editor ? (
            <DocQuoteToolbar
              editor={editor}
              viewport={surface}
              environmentId={environmentId}
              docId={currentId}
              quoteThreadRef={quoteThreadRef}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

const SLASH_ICONS: Record<SlashCommandId, ReactNode> = {
  text: <TextIcon />,
  heading1: <Heading1Icon />,
  heading2: <Heading2Icon />,
  heading3: <Heading3Icon />,
  bulletList: <ListIcon />,
  orderedList: <ListOrderedIcon />,
  taskList: <ListTodoIcon />,
  quote: <QuoteIcon />,
  code: <CodeIcon />,
  divider: <MinusIcon />,
};

function sameSlashState(a: SlashMenuState | null, b: SlashMenuState | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.active === b.active && a.from === b.from && a.query === b.query && a.index === b.index;
}

const SLASH_MENU_MAX_HEIGHT = 320;
// Below this much room under the line, the menu opens above it instead (when there's more there).
const SLASH_MENU_MIN_BELOW = 200;
const SLASH_MENU_GAP = 6;
const SLASH_MENU_EDGE = 8;
// Past this many characters with nothing matching, the slash was just text.
const SLASH_NO_RESULTS_MAX_QUERY = 4;

/** Places the menu under the caret like Notion: below unless there's truly no room, shrunk to fit. */
function placeSlashMenu(
  menu: HTMLElement,
  editor: Editor,
  from: number,
  lockedSide: "top" | "bottom" | null,
): "top" | "bottom" {
  const caret = editor.view.coordsAtPos(from);
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const below = viewportHeight - caret.bottom - SLASH_MENU_GAP - SLASH_MENU_EDGE;
  const above = caret.top - SLASH_MENU_GAP - SLASH_MENU_EDGE;
  const natural = Math.min(menu.scrollHeight, SLASH_MENU_MAX_HEIGHT);
  // The side is picked once per menu, so narrowing the list never makes it jump across the line.
  const placeBelow =
    lockedSide === null
      ? below >= Math.min(natural, SLASH_MENU_MIN_BELOW) || below >= above
      : lockedSide === "bottom";
  const maxHeight = Math.max(0, Math.min(SLASH_MENU_MAX_HEIGHT, placeBelow ? below : above));
  const height = Math.min(natural, maxHeight);
  const width = menu.offsetWidth;
  const left = Math.min(
    Math.max(SLASH_MENU_EDGE, caret.left - SLASH_MENU_EDGE),
    viewportWidth - width - SLASH_MENU_EDGE,
  );
  const top = placeBelow ? caret.bottom + SLASH_MENU_GAP : caret.top - SLASH_MENU_GAP - height;
  menu.style.maxHeight = `${maxHeight}px`;
  menu.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  const side = placeBelow ? "bottom" : "top";
  menu.dataset.side = side;
  return side;
}

function keepInView(element: HTMLElement | null): void {
  element?.scrollIntoView({ block: "nearest" });
}

function DocSlashMenu({ editor }: { editor: Editor }) {
  const resolve = useMessages();
  const menuRef = useRef<HTMLDivElement | null>(null);
  const slash = useEditorState({
    editor,
    selector: ({ editor: current }) =>
      current ? (slashMenuKey.getState(current.state) ?? null) : null,
    equalityFn: sameSlashState,
  });
  const items = slash?.active ? filterSlashItems(slash.query, resolve) : [];
  const open =
    !!slash?.active && (items.length > 0 || slash.query.length <= SLASH_NO_RESULTS_MAX_QUERY);
  const selected = wrapIndex(slash?.index ?? 0, items.length);
  const from = slash?.from ?? 0;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Positions a fixed popup against the caret and follows scrolls, resizes and its own height as the filter narrows.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!open || !menu) return;
    let side: "top" | "bottom" | null = null;
    const place = () => {
      side = placeSlashMenu(menu, editor, from, side);
    };
    const repick = () => {
      side = null;
      place();
    };
    place();
    const stopResize = observeResize(menu, place);
    // Scrolling or resizing moves the line itself, so the side is chosen again; the list narrowing
    // as you type (the observed resize) keeps it.
    window.addEventListener("scroll", repick, true);
    window.addEventListener("resize", repick);
    return () => {
      stopResize();
      window.removeEventListener("scroll", repick, true);
      window.removeEventListener("resize", repick);
    };
  }, [open, editor, from]);

  if (!open || !slash) return null;
  return createPortal(
    <div
      ref={menuRef}
      data-doc-slash-menu=""
      className="popup-glass"
      role="listbox"
      aria-label={resolve(msg("Blocks"))}
      // Keep focus (and the caret) in the editor while the pointer is over the menu.
      onMouseDown={(event) => event.preventDefault()}
    >
      {items.length === 0 ? (
        <div data-doc-slash-empty="">{resolve(msg("No results"))}</div>
      ) : (
        items.map((item, index) => (
          <div
            key={item.id}
            role="option"
            aria-selected={index === selected}
            data-doc-slash-item=""
            data-highlighted={index === selected ? "" : undefined}
            ref={index === selected ? keepInView : undefined}
            // Hover moves the highlight only when the pointer really moves, so a menu that opens
            // under a resting pointer doesn't steal the keyboard's place.
            onMouseMove={() => {
              if (index !== selected) {
                editor.view.dispatch(editor.state.tr.setMeta(slashMenuKey, { set: index }));
              }
            }}
            onClick={() => runSlashCommand(editor, slash, item.id)}
          >
            <span data-doc-slash-icon="">{SLASH_ICONS[item.id]}</span>
            <span data-doc-slash-label="">{item.label}</span>
            {item.hint ? <kbd data-doc-slash-hint="">{item.hint}</kbd> : null}
          </div>
        ))
      )}
    </div>,
    document.body,
  );
}

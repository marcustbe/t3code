import { type Editor, Extension, Node } from "@tiptap/core";
import { Code } from "@tiptap/extension-code";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import StarterKit from "@tiptap/starter-kit";
import { msg } from "gt-react";

import { m } from "~/i18n/messages";

import { RAW_MARKDOWN_NODE } from "./docMarkdown";

/** Marks transactions that bring in the file's contents rather than the user's typing. */
export const DOC_EXTERNAL_CHANGE = "docExternalChange";

/** Fired on the editor DOM when ↑ or Backspace leaves the top of the doc, so the title takes focus. */
export const DOC_EXIT_TOP_EVENT = "doc-exit-top";

const RawMarkdown = Node.create({
  name: RAW_MARKDOWN_NODE,
  group: "block",
  content: "text*",
  marks: "",
  code: true,
  defining: true,
  parseHTML: () => [{ tag: "pre[data-raw-markdown]", preserveWhitespace: "full" }],
  renderHTML: () => [
    "pre",
    { "data-raw-markdown": "", class: "doc-raw-markdown", spellcheck: "false" },
    0,
  ],
});

export interface SlashMenuState {
  readonly active: boolean;
  /** Position of the `/`. */
  readonly from: number;
  readonly to: number;
  readonly query: string;
  /** Unbounded; the menu wraps it into its item count. */
  readonly index: number;
  readonly dismissedFrom: number | null;
}

type SlashMeta = { readonly move: number } | { readonly set: number } | { readonly dismiss: true };

export const slashMenuKey = new PluginKey<SlashMenuState>("docSlashMenu");

const INACTIVE: SlashMenuState = {
  active: false,
  from: 0,
  to: 0,
  query: "",
  index: 0,
  dismissedFrom: null,
};

function findSlash(state: EditorState): { from: number; to: number; query: string } | null {
  const { selection } = state;
  if (!selection.empty) return null;
  const { $from } = selection;
  if (!$from.parent.isTextblock || $from.parent.type.spec.code) return null;
  // Inside inline code a slash is just text (paths, `a/b`).
  if ($from.marks().some((mark) => mark.type.spec.code)) return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "￼");
  const match = /(?:^|\s)\/([^\s/]{0,30})$/.exec(before);
  if (!match) return null;
  const query = match[1] ?? "";
  return { from: $from.pos - query.length - 1, to: $from.pos, query };
}

function nextSlashState(tr: Transaction, previous: SlashMenuState, state: EditorState) {
  const meta = tr.getMeta(slashMenuKey) as SlashMeta | undefined;
  const found = findSlash(state);
  if (!found) return INACTIVE;
  if (meta && "dismiss" in meta) return { ...INACTIVE, dismissedFrom: found.from };
  if (previous.dismissedFrom === found.from) return { ...INACTIVE, dismissedFrom: found.from };
  const sameQuery =
    previous.active && previous.from === found.from && previous.query === found.query;
  if (meta && "set" in meta)
    return { active: true, ...found, index: meta.set, dismissedFrom: null };
  const index = (sameQuery ? previous.index : 0) + (meta && "move" in meta ? meta.move : 0);
  return { active: true, ...found, index, dismissedFrom: null };
}

/** ↑ on the first line, or Backspace in an empty first block, steps up into the title like Notion. */
function leavesTop(view: EditorView, event: KeyboardEvent): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false;
  const { selection } = view.state;
  if (!selection.empty) return false;
  const { $from } = selection;
  if ($from.index(0) !== 0) return false;
  if (event.key === "ArrowUp") return $from.parent.isTextblock && view.endOfTextblock("up");
  if (event.key !== "Backspace") return false;
  return $from.depth === 1 && $from.parent.content.size === 0 && view.state.doc.childCount === 1;
}

const DocBehaviour = Extension.create({
  name: "docBehaviour",
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin<SlashMenuState>({
        key: slashMenuKey,
        state: {
          init: () => INACTIVE,
          apply: (tr, previous, _old, state) => nextSlashState(tr, previous, state),
        },
        props: {
          decorations: (state) => {
            const slash = slashMenuKey.getState(state);
            if (!slash?.active) return null;
            const marks = [Decoration.inline(slash.from, slash.to, { class: "doc-slash-query" })];
            if (slash.query.length === 0) {
              marks.push(
                Decoration.widget(
                  slash.to,
                  () => {
                    const hint = document.createElement("span");
                    hint.className = "doc-slash-filter-hint";
                    hint.dataset.placeholder = m(msg("Type to filter…"));
                    return hint;
                  },
                  { side: 1, ignoreSelection: true, key: "doc-slash-filter-hint" },
                ),
              );
            }
            return DecorationSet.create(state.doc, marks);
          },
          handleKeyDown: (view, event) => {
            const slash = slashMenuKey.getState(view.state);
            if (!slash?.active && !event.isComposing && leavesTop(view, event)) {
              event.preventDefault();
              view.dom.dispatchEvent(new CustomEvent(DOC_EXIT_TOP_EVENT, { bubbles: true }));
              return true;
            }
            if (!slash?.active || event.isComposing) return false;
            const move = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
            if (move !== 0) {
              view.dispatch(view.state.tr.setMeta(slashMenuKey, { move }));
              return true;
            }
            if (event.key === "Escape") {
              view.dispatch(view.state.tr.setMeta(slashMenuKey, { dismiss: true }));
              return true;
            }
            if (event.key !== "Enter" && event.key !== "Tab") return false;
            const items = filterSlashItems(slash.query, m);
            const item = items[wrapIndex(slash.index, items.length)];
            if (!item) return false;
            runSlashCommand(editor, slash, item.id);
            return true;
          },
        },
      }),
      new Plugin({
        key: new PluginKey("docPlaceholder"),
        props: {
          decorations: (state) => {
            const { selection } = state;
            const { $from } = selection;
            if (!selection.empty || $from.depth !== 1) return null;
            const parent = $from.parent;
            if (parent.type.name !== "paragraph" || parent.content.size > 0) return null;
            return DecorationSet.create(state.doc, [
              Decoration.node($from.before(), $from.after(), {
                class: "doc-editor-empty-line",
                "data-placeholder": m(msg("Type '/' for commands")),
              }),
            ]);
          },
        },
      }),
    ];
  },
});

/** Obsidian `[[Note]]`, `[[Note#Heading]]` and `[[Note|alias]]` links; group 1 is the note. */
export const WIKI_LINK = /\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/g;

function wikiLinkDecorations(doc: EditorState["doc"]): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text || node.marks.some((mark) => mark.type.name === "code")) return;
    for (const match of node.text.matchAll(WIKI_LINK)) {
      const from = pos + (match.index ?? 0);
      decorations.push(
        Decoration.inline(from, from + match[0].length, {
          class: "doc-wikilink",
          "data-wikilink": match[1]!.trim(),
        }),
      );
    }
  });
  return DecorationSet.create(doc, decorations);
}

const WikiLinks = Extension.create({
  name: "docWikiLinks",
  addProseMirrorPlugins() {
    const key = new PluginKey<DecorationSet>("docWikiLinks");
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_, state) => wikiLinkDecorations(state.doc),
          apply: (tr, previous) => (tr.docChanged ? wikiLinkDecorations(tr.doc) : previous),
        },
        props: { decorations: (state) => key.getState(state) ?? null },
      }),
    ];
  },
});

// Module scope keeps extension identity stable across renders.
export const DOC_EXTENSIONS = [
  StarterKit.configure({
    code: false,
    underline: false,
    link: {
      openOnClick: false,
      autolink: true,
      linkOnPaste: true,
      defaultProtocol: "https",
      HTMLAttributes: { target: null, rel: "noopener noreferrer" },
    },
  }),
  // Inline code may sit inside links and bold text, as it can in Markdown.
  Code.extend({ excludes: "code" }),
  TaskList,
  TaskItem.configure({ nested: true }),
  RawMarkdown,
  DocBehaviour,
  WikiLinks,
];

export type SlashCommandId =
  | "text"
  | "heading1"
  | "heading2"
  | "heading3"
  | "bulletList"
  | "orderedList"
  | "taskList"
  | "quote"
  | "code"
  | "divider";

export interface SlashItem {
  readonly id: SlashCommandId;
  readonly label: string;
  readonly keywords: string;
  /** The Markdown you could type instead, shown at the row's end like Notion's shortcuts. */
  readonly hint: string;
}

const SLASH_ITEMS: ReadonlyArray<SlashItem> = [
  { id: "text", label: msg("Text"), keywords: "text paragraph plain", hint: "" },
  { id: "heading1", label: msg("Heading 1"), keywords: "heading h1 title", hint: "#" },
  { id: "heading2", label: msg("Heading 2"), keywords: "heading h2 subtitle", hint: "##" },
  { id: "heading3", label: msg("Heading 3"), keywords: "heading h3", hint: "###" },
  {
    id: "bulletList",
    label: msg("Bulleted list"),
    keywords: "bulleted list ul unordered",
    hint: "-",
  },
  {
    id: "orderedList",
    label: msg("Numbered list"),
    keywords: "numbered list ol ordered",
    hint: "1.",
  },
  { id: "taskList", label: msg("To-do"), keywords: "todo task checkbox check list", hint: "[]" },
  { id: "quote", label: msg("Quote"), keywords: "quote blockquote", hint: ">" },
  { id: "code", label: msg("Code"), keywords: "code block snippet", hint: "```" },
  { id: "divider", label: msg("Divider"), keywords: "divider hr rule line separator", hint: "---" },
];

export function filterSlashItems(
  query: string,
  resolve: (message: string) => string,
): ReadonlyArray<SlashItem> {
  const needle = query.toLowerCase();
  const items = SLASH_ITEMS.map((item) => ({ ...item, label: resolve(item.label) }));
  if (needle.length === 0) return items;
  // Label prefixes first ("/h" → headings), then keyword prefixes, then anywhere in the label.
  const rank = (item: SlashItem): number => {
    const label = item.label.toLowerCase();
    if (label.startsWith(needle)) return 0;
    if (item.keywords.split(" ").some((keyword) => keyword.startsWith(needle))) return 1;
    if (label.includes(needle)) return 2;
    return 3;
  };
  return items
    .map((item, order) => ({ item, order, rank: rank(item) }))
    .filter((entry) => entry.rank < 3)
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .map((entry) => entry.item);
}

export function wrapIndex(index: number, count: number): number {
  return count === 0 ? 0 : ((index % count) + count) % count;
}

export function runSlashCommand(editor: Editor, state: SlashMenuState, id: SlashCommandId): void {
  const chain = editor.chain().focus().deleteRange({ from: state.from, to: state.to });
  switch (id) {
    case "text":
      chain.setParagraph().run();
      return;
    case "heading1":
    case "heading2":
    case "heading3":
      chain.setHeading({ level: Number(id.slice(-1)) as 1 | 2 | 3 }).run();
      return;
    case "bulletList":
      (editor.isActive("bulletList") ? chain : chain.toggleBulletList()).run();
      return;
    case "orderedList":
      (editor.isActive("orderedList") ? chain : chain.toggleOrderedList()).run();
      return;
    case "taskList":
      (editor.isActive("taskList") ? chain : chain.toggleTaskList()).run();
      return;
    case "quote":
      chain.setParagraph().wrapIn("blockquote").run();
      return;
    case "code":
      chain.setCodeBlock().run();
      return;
    case "divider":
      chain.setHorizontalRule().run();
  }
}

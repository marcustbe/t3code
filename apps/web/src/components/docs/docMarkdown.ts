import type { JSONContent } from "@tiptap/core";
import type {
  BlockContent,
  DefinitionContent,
  List,
  ListItem,
  Nodes,
  PhrasingContent,
  RootContent,
} from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

/** Opaque block that keeps Markdown the editor can't model (tables, images, html…) verbatim. */
export const RAW_MARKDOWN_NODE = "rawMarkdown";

type Mark = NonNullable<JSONContent["marks"]>[number];

const parser = unified().use(remarkParse).use(remarkGfm);

const FRONTMATTER = /^(---|\+\+\+)\r?\n[\s\S]*?\r?\n\1[ \t]*(?:\r?\n|$)/;

export function markdownToDocJson(markdown: string): JSONContent {
  const source = markdown.replace(/\r\n?/g, "\n");
  const content: JSONContent[] = [];
  let body = source;
  let offset = 0;
  const frontmatter = FRONTMATTER.exec(source);
  if (frontmatter) {
    content.push(rawBlock(frontmatter[0].replace(/\n$/, "")));
    offset = frontmatter[0].length;
    body = source.slice(offset);
  }
  const root = parser.parse(body);
  const context: ParseContext = { source: body };
  for (const child of root.children) content.push(...blockToJson(child, context));
  if (content.length === 0) content.push({ type: "paragraph" });
  return { type: "doc", content };
}

interface ParseContext {
  readonly source: string;
}

function rawBlock(source: string): JSONContent {
  return source.length === 0
    ? { type: RAW_MARKDOWN_NODE }
    : { type: RAW_MARKDOWN_NODE, content: [{ type: "text", text: source }] };
}

/** The node's source, with the container prefixes (`> `, list indent) of later lines removed. */
function rawSource(node: Nodes, context: ParseContext): string {
  const start = node.position?.start;
  const end = node.position?.end;
  if (start?.offset === undefined || end?.offset === undefined) return "";
  const lines = context.source.slice(start.offset, end.offset).split("\n");
  const column = start.column - 1;
  return lines
    .map((line, index) => {
      if (index === 0 || column === 0) return line;
      const prefix = line.slice(0, column);
      if (/^[ \t>]*$/.test(prefix)) return line.slice(column);
      return line.replace(/^[ \t]+/, "");
    })
    .join("\n")
    .replace(/\s+$/, "");
}

function blockToJson(node: RootContent, context: ParseContext): JSONContent[] {
  switch (node.type) {
    case "paragraph": {
      const inline = inlineToJson(node.children, []);
      return inline === null
        ? [rawBlock(rawSource(node, context))]
        : [withContent({ type: "paragraph" }, inline)];
    }
    case "heading": {
      const inline = inlineToJson(node.children, []);
      return inline === null
        ? [rawBlock(rawSource(node, context))]
        : [withContent({ type: "heading", attrs: { level: node.depth } }, inline)];
    }
    case "thematicBreak":
      return [{ type: "horizontalRule" }];
    case "blockquote":
      return [
        {
          type: "blockquote",
          content: nonEmptyBlocks(node.children.flatMap((child) => blockToJson(child, context))),
        },
      ];
    case "code": {
      const language = [node.lang, node.meta].filter(Boolean).join(" ");
      return [
        withContent(
          { type: "codeBlock", attrs: { language: language || null } },
          node.value ? [{ type: "text", text: node.value }] : [],
        ),
      ];
    }
    case "list":
      return listToJson(node, context);
    default:
      return [rawBlock(rawSource(node, context))];
  }
}

function listToJson(list: List, context: ParseContext): JSONContent[] {
  // A Markdown list may mix task and plain items; the editor keeps them as separate lists.
  const runs: Array<{ task: boolean; items: ListItem[] }> = [];
  for (const item of list.children) {
    const task = !list.ordered && typeof item.checked === "boolean";
    const last = runs.at(-1);
    if (last && last.task === task) last.items.push(item);
    else runs.push({ task, items: [item] });
  }
  let start = list.start ?? 1;
  return runs.map((run) => {
    const items = run.items.map((item) =>
      run.task
        ? {
            type: "taskItem",
            attrs: { checked: item.checked === true },
            content: listItemBlocks(item, context),
          }
        : { type: "listItem", content: listItemBlocks(item, context) },
    );
    if (run.task) return { type: "taskList", content: items };
    if (!list.ordered) return { type: "bulletList", content: items };
    const json = { type: "orderedList", attrs: { start }, content: items };
    start += items.length;
    return json;
  });
}

function listItemBlocks(item: ListItem, context: ParseContext): JSONContent[] {
  const blocks = item.children.flatMap((child) =>
    blockToJson(child as BlockContent | DefinitionContent, context),
  );
  // List items open with a paragraph in the editor's schema.
  if (blocks[0]?.type !== "paragraph") blocks.unshift({ type: "paragraph" });
  return blocks;
}

function nonEmptyBlocks(blocks: JSONContent[]): JSONContent[] {
  return blocks.length > 0 ? blocks : [{ type: "paragraph" }];
}

function withContent(node: JSONContent, content: JSONContent[]): JSONContent {
  return content.length > 0 ? { ...node, content } : node;
}

/** Null when the content holds something only raw Markdown can keep (images, html, references). */
function inlineToJson(
  nodes: ReadonlyArray<PhrasingContent>,
  marks: ReadonlyArray<Mark>,
): JSONContent[] | null {
  const out: JSONContent[] = [];
  for (const node of nodes) {
    switch (node.type) {
      case "text":
        if (node.value) out.push(textJson(node.value, marks));
        break;
      case "inlineCode":
        out.push(textJson(node.value, [...marks, { type: "code" }]));
        break;
      case "break":
        out.push({ type: "hardBreak" });
        break;
      case "strong":
      case "emphasis":
      case "delete":
      case "link": {
        const mark: Mark =
          node.type === "link"
            ? { type: "link", attrs: { href: node.url, title: node.title ?? null } }
            : {
                type:
                  node.type === "strong" ? "bold" : node.type === "emphasis" ? "italic" : "strike",
              };
        const inner = inlineToJson(node.children, [...marks, mark]);
        if (inner === null) return null;
        out.push(...inner);
        break;
      }
      default:
        return null;
    }
  }
  return out;
}

function textJson(text: string, marks: ReadonlyArray<Mark>): JSONContent {
  return marks.length > 0 ? { type: "text", text, marks: [...marks] } : { type: "text", text };
}

export function docJsonToMarkdown(doc: JSONContent): string {
  const body = serializeBlocks(doc.content ?? []);
  return body.length > 0 ? `${body}\n` : "";
}

function serializeBlocks(blocks: ReadonlyArray<JSONContent>, tight = false): string {
  const parts: string[] = [];
  let previousMarker: string | null = null;
  for (const block of blocks) {
    const serialized = serializeBlock(block, previousMarker);
    if (serialized === null) continue;
    previousMarker = serialized.marker;
    const separator =
      parts.length === 0
        ? ""
        : tight && isListNode(block) && canInterruptParagraph(block)
          ? "\n"
          : "\n\n";
    parts.push(separator + serialized.text);
  }
  return parts.join("");
}

function isListNode(node: JSONContent | undefined): boolean {
  return node?.type === "bulletList" || node?.type === "orderedList" || node?.type === "taskList";
}

function canInterruptParagraph(list: JSONContent): boolean {
  return list.type !== "orderedList" || orderedStart(list) === 1;
}

function orderedStart(list: JSONContent): number {
  const start = Number(list.attrs?.start ?? 1);
  return Number.isFinite(start) && start >= 0 ? Math.floor(start) : 1;
}

interface SerializedBlock {
  readonly text: string;
  /** A list's marker; the next list must use another one or the two merge on reparse. */
  readonly marker: string | null;
}

/** Null for blocks Markdown can't hold, such as an empty paragraph. */
function serializeBlock(block: JSONContent, previousMarker: string | null): SerializedBlock | null {
  if (isListNode(block)) return serializeList(block, previousMarker);
  const text = serializeLeafOrQuote(block);
  return text === null ? null : { text, marker: null };
}

function serializeList(list: JSONContent, previousMarker: string | null): SerializedBlock {
  if (list.type === "orderedList") {
    const delimiter = previousMarker === "." ? ")" : ".";
    const start = orderedStart(list);
    const text = (list.content ?? [])
      .map((item, index) => {
        const marker = `${start + index}${delimiter} `;
        return serializeListItem(item, marker, marker.length);
      })
      .join("\n");
    return { text, marker: delimiter };
  }
  const bullet = previousMarker === "-" ? "*" : "-";
  const text = (list.content ?? [])
    .map((item) => {
      const checkbox =
        list.type === "taskList" ? (item.attrs?.checked === true ? "[x] " : "[ ] ") : "";
      return serializeListItem(item, `${bullet} ${checkbox}`, 2);
    })
    .join("\n");
  return { text, marker: bullet };
}

function serializeLeafOrQuote(block: JSONContent): string | null {
  switch (block.type) {
    case "paragraph": {
      const text = serializeInline(block.content ?? [], { heading: false });
      return text.length > 0 ? text : null;
    }
    case "heading": {
      const level = Math.min(6, Math.max(1, Number(block.attrs?.level ?? 1)));
      const text = serializeInline(block.content ?? [], { heading: true });
      return `${"#".repeat(level)}${text ? ` ${text}` : ""}`;
    }
    case "horizontalRule":
      return "---";
    case "blockquote": {
      const inner = serializeBlocks(block.content ?? []);
      return prefixLines(inner, "> ", "> ");
    }
    case "codeBlock": {
      const code = plainText(block);
      const longest = Math.max(2, ...[...code.matchAll(/`{3,}/g)].map((match) => match[0].length));
      const fence = "`".repeat(longest + 1);
      const language = typeof block.attrs?.language === "string" ? block.attrs.language.trim() : "";
      return `${fence}${language}\n${code ? `${code}\n` : ""}${fence}`;
    }
    case RAW_MARKDOWN_NODE: {
      const text = plainText(block).replace(/\s+$/, "");
      return text.length > 0 ? text : null;
    }
    default: {
      const text = plainText(block);
      return text.length > 0 ? escapeText(text, { lineStart: true, before: "", after: "" }) : null;
    }
  }
}

function serializeListItem(item: JSONContent, marker: string, indent: number): string {
  const inner = serializeBlocks(item.content ?? [], true);
  if (inner.length === 0) return marker.trimEnd();
  return prefixLines(inner, marker, " ".repeat(indent));
}

function prefixLines(text: string, first: string, rest: string): string {
  return text
    .split("\n")
    .map((line, index) => {
      const prefix = index === 0 ? first : rest;
      return line.length === 0 ? prefix.trimEnd() : prefix + line;
    })
    .join("\n");
}

function plainText(node: JSONContent): string {
  if (node.type === "text") return node.text ?? "";
  if (node.type === "hardBreak") return "\n";
  return (node.content ?? []).map(plainText).join("");
}

const MARK_ORDER = ["link", "bold", "italic", "strike", "code"] as const;
type InlineMark = { readonly type: string; readonly attrs?: Record<string, unknown> };

interface Segment {
  readonly kind: "text" | "break";
  readonly text: string;
  readonly marks: ReadonlyArray<InlineMark>;
}

function segmentsOf(nodes: ReadonlyArray<JSONContent>): Segment[] {
  const segments: Segment[] = [];
  for (const node of nodes) {
    const marks = (node.marks ?? [])
      .filter((mark) => (MARK_ORDER as ReadonlyArray<string>).includes(mark.type))
      .map((mark) => ({ type: mark.type, ...(mark.attrs ? { attrs: mark.attrs } : {}) }));
    if (node.type === "hardBreak") segments.push({ kind: "break", text: "", marks });
    else if (node.type === "text" && node.text)
      segments.push({ kind: "text", text: node.text, marks });
  }
  return segments;
}

function sameMark(a: InlineMark, b: InlineMark): boolean {
  if (a.type !== b.type) return false;
  if (a.type !== "link") return true;
  return a.attrs?.href === b.attrs?.href && (a.attrs?.title ?? null) === (b.attrs?.title ?? null);
}

function hasMark(marks: ReadonlyArray<InlineMark>, mark: InlineMark): boolean {
  return marks.some((candidate) => sameMark(candidate, mark));
}

function markOpen(mark: InlineMark): string {
  switch (mark.type) {
    case "link":
      return "[";
    case "bold":
      return "**";
    case "italic":
      return "*";
    case "strike":
      return "~~";
    default:
      return "";
  }
}

function markClose(mark: InlineMark): string {
  switch (mark.type) {
    case "link": {
      const href = String(mark.attrs?.href ?? "");
      const destination = /[\s()<>]/.test(href) ? `<${href.replace(/[<>]/g, "")}>` : href;
      const title = mark.attrs?.title;
      return `](${destination}${typeof title === "string" && title ? ` "${title.replace(/"/g, '\\"')}"` : ""})`;
    }
    case "bold":
      return "**";
    case "italic":
      return "*";
    case "strike":
      return "~~";
    default:
      return "";
  }
}

function autolinkText(segment: Segment, link: InlineMark): string | null {
  const href = String(link.attrs?.href ?? "");
  if (link.attrs?.title) return null;
  if (segment.marks.length !== 1) return null;
  const text = segment.text;
  if (text === href || `http://${text}` === href || `mailto:${text}` === href) {
    if (/^(https?:\/\/|www\.)[^\s<>]*[\p{L}\p{N}/]$/u.test(text)) return text;
    if (`mailto:${text}` === href && /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(text)) return text;
    if (text === href && /^[a-z][a-z0-9+.-]*:[^\s<>]*$/i.test(text)) return `<${text}>`;
  }
  return null;
}

function codeSpan(text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((match) => match[0].length));
  const fence = "`".repeat(longest + 1);
  const pad =
    text.startsWith("`") || text.endsWith("`") || (/^ .*[^ ].* $/.test(text) && text.length > 2)
      ? " "
      : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}

function serializeInline(
  nodes: ReadonlyArray<JSONContent>,
  options: { readonly heading: boolean },
): string {
  const segments = segmentsOf(nodes).map((segment) =>
    options.heading && segment.kind === "text"
      ? { ...segment, text: segment.text.replace(/\n/g, " ") }
      : segment,
  );
  let out = "";
  const open: InlineMark[] = [];
  let pendingTrail = "";

  const lineStart = () => out.length === 0 || out.endsWith("\n");
  const emitText = (text: string, after: string) => {
    out += escapeText(text, { lineStart: lineStart(), before: out.slice(-1), after });
  };

  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index]!;
    const nextText = segments[index + 1]?.text ?? "";
    if (segment.kind === "break") {
      if (options.heading) {
        pendingTrail += " ";
        continue;
      }
      out += pendingTrail;
      pendingTrail = "";
      // A hard break inside open marks would split them; close them first.
      while (open.length > 0) out += markClose(open.pop()!);
      out += "\\\n";
      continue;
    }

    // An autolink is written bare; it can't nest other marks.
    const link = segment.marks.find((mark) => mark.type === "link");
    const autolink = link && !hasMark(open, link) ? autolinkText(segment, link) : null;
    const wanted = autolink === null ? segment.marks : [];

    // Close marks this segment doesn't carry (and everything opened after them).
    const keep = open.findIndex((mark) => !hasMark(wanted, mark));
    if (keep !== -1) {
      const closing = open.splice(keep);
      for (const mark of closing.toReversed()) out += markClose(mark);
    }

    const leading = /^\s*/.exec(segment.text)?.[0] ?? "";
    const rest = segment.text.slice(leading.length);
    const trailing = /\s*$/.exec(rest)?.[0] ?? "";
    const core = rest.slice(0, rest.length - trailing.length);

    out += pendingTrail;
    pendingTrail = "";
    if (leading) emitText(leading, core || nextText);
    if (!core) {
      pendingTrail = trailing;
      continue;
    }

    if (autolink !== null) {
      out += autolink;
      pendingTrail = trailing;
      continue;
    }

    const opening = wanted
      .filter((mark) => !hasMark(open, mark))
      .toSorted((a, b) => markRank(a, b, segments, index));
    for (const mark of opening) {
      out += markOpen(mark);
      open.push(mark);
    }
    const code = open.some((mark) => mark.type === "code");
    if (code) out += codeSpan(core);
    else {
      const inLink = open.some((mark) => mark.type === "link");
      out += escapeText(core, {
        lineStart: lineStart(),
        before: out.slice(-1),
        after: trailing || nextText,
        inLink,
      });
    }
    pendingTrail = trailing;
  }
  while (open.length > 0) out += markClose(open.pop()!);
  if (pendingTrail && !options.heading) out += pendingTrail;
  const text = out.replace(/[ \t]+$/gm, "").replace(/^[ \t]+/gm, "");
  return options.heading
    ? text.replace(/(\s)(#+)$/, (_match, space, hashes) => `${space}\\${hashes}`)
    : text;
}

/** Marks that run further open first, so they wrap the shorter ones; code always innermost. */
function markRank(a: InlineMark, b: InlineMark, segments: ReadonlyArray<Segment>, index: number) {
  if (a.type === "code") return 1;
  if (b.type === "code") return -1;
  if (a.type === "link" && b.type !== "link") return -1;
  if (b.type === "link" && a.type !== "link") return 1;
  return reach(b, segments, index) - reach(a, segments, index);
}

function reach(mark: InlineMark, segments: ReadonlyArray<Segment>, index: number): number {
  let end = index;
  while (end + 1 < segments.length && hasMark(segments[end + 1]!.marks, mark)) end++;
  return end - index;
}

const WORD = /[\p{L}\p{N}]/u;
const SPACE = /^$|\s/;

/** Escapes what Markdown would otherwise read as syntax, leaving ordinary prose untouched. */
export function escapeText(
  text: string,
  context: {
    readonly lineStart: boolean;
    readonly before: string;
    readonly after: string;
    readonly inLink?: boolean;
  },
): string {
  const multiline = text.includes("\n");
  let out = "";
  let atLineStart = context.lineStart;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    const prev = index === 0 ? context.before : text[index - 1]!;
    const next = index + 1 < text.length ? text[index + 1]! : context.after.charAt(0);
    if (char === "\n") {
      out += char;
      atLineStart = true;
      continue;
    }
    if (atLineStart) {
      const line = text.slice(index).split("\n")[0]!;
      atLineStart = false;
      if (/^[ \t]/.test(char)) {
        atLineStart = true;
        continue;
      }
      if (/^#{1,6}(\s|$)/.test(line) || /^[>+-](\s|$)/.test(line) || /^\*(\s|$)/.test(line)) {
        out += `\\${char}`;
        continue;
      }
      if (/^([-*_])(\s*\1){2,}\s*$/.test(line) || /^(=+|-+)\s*$/.test(line)) {
        out += `\\${char}`;
        continue;
      }
      const ordered = /^(\d{1,9})([.)])(\s|$)/.exec(line);
      if (ordered) {
        out += `${ordered[1]}\\${ordered[2]}`;
        index += ordered[1]!.length;
        continue;
      }
      if (/^\[[ xX]\]\s/.test(line)) {
        out += "\\[";
        continue;
      }
    }
    switch (char) {
      case "\\":
        out += /[!-/:-@[-`{-~]/.test(next) || next === "" || next === "\n" ? "\\\\" : char;
        break;
      case "`":
        out += "\\`";
        break;
      case "*":
      case "~":
        out +=
          SPACE.test(prev) && SPACE.test(next) && prev !== "" && next !== "" ? char : `\\${char}`;
        break;
      case "_":
        out +=
          WORD.test(prev) && WORD.test(next)
            ? char
            : SPACE.test(prev) && SPACE.test(next) && prev !== "" && next !== ""
              ? char
              : "\\_";
        break;
      case "[": {
        const rest = text.slice(index + 1) + context.after;
        out += context.inLink || /^[^\]]*\](\(|\[|:)/.test(rest) ? "\\[" : char;
        break;
      }
      case "]":
        out += context.inLink ? "\\]" : char;
        break;
      case "<":
        out += /[A-Za-z/!?]/.test(next) ? "\\<" : char;
        break;
      case "&":
        out += /^&(#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);/i.test(text.slice(index)) ? "\\&" : char;
        break;
      case "|":
        out += multiline ? "\\|" : char;
        break;
      default:
        out += char;
    }
  }
  return out;
}

import type { Image, Link, PhrasingContent, Root, RootContent, Text } from "mdast";

// CommonMark ends a bare destination at a space, leaving `![a](/Voice notes/a.mp3)` as text. Agents
// write host paths like this, so an absolute path left as text may hold spaces and `(2)`-style parens.
const SPACED_PATH_DESTINATION =
  /(!?)\[([^[\]\n]*)\]\(((?:\/|file:\/\/|[A-Za-z]:[\\/])(?:[^\n()"]|\([^\n()]*\))*?)(?:\s+"([^"\n]*)")?\s*\)/g;

export type SpacedPathSegment =
  | { readonly kind: "text"; readonly value: string }
  | {
      readonly kind: "image" | "link";
      readonly url: string;
      readonly label: string;
      readonly title?: string;
      /** The Markdown this segment was read from. */
      readonly source: string;
    };

/**
 * Text a renderer left unparsed, split where it holds an image or link whose absolute path
 * destination has spaces; null when it holds none. Shared by the remark and Words renderers.
 */
export function splitSpacedPathDestinations(value: string): SpacedPathSegment[] | null {
  if (!value.includes("](")) return null;
  const parts: SpacedPathSegment[] = [];
  let offset = 0;
  for (const match of value.matchAll(SPACED_PATH_DESTINATION)) {
    const [whole, bang, label = "", rawUrl = "", title] = match;
    const url = rawUrl.trimEnd();
    // A destination without whitespace already parsed, so a match here is something else.
    if (!/\s/.test(url)) continue;
    if (match.index > offset) parts.push({ kind: "text", value: value.slice(offset, match.index) });
    parts.push({
      kind: bang ? "image" : "link",
      url,
      label,
      ...(title === undefined ? {} : { title }),
      source: whole,
    });
    offset = match.index + whole.length;
  }
  if (offset === 0) return null;
  if (offset < value.length) parts.push({ kind: "text", value: value.slice(offset) });
  return parts;
}

function splitText(text: Text): PhrasingContent[] | null {
  const segments = splitSpacedPathDestinations(text.value);
  if (!segments) return null;
  return segments.map((segment): PhrasingContent => {
    if (segment.kind === "text") return { type: "text", value: segment.value };
    const titleProps = segment.title === undefined ? {} : { title: segment.title };
    return segment.kind === "image"
      ? ({ type: "image", url: segment.url, alt: segment.label, ...titleProps } satisfies Image)
      : ({
          type: "link",
          url: segment.url,
          ...titleProps,
          children: segment.label ? [{ type: "text", value: segment.label }] : [],
        } satisfies Link);
  });
}

export function remarkSpacedPathDestinations() {
  return (tree: Root) => {
    const visit = (node: Root | RootContent) => {
      if (!("children" in node) || node.type === "link" || node.type === "linkReference") return;
      const children = node.children as Array<RootContent>;
      for (let index = children.length - 1; index >= 0; index--) {
        const child = children[index]!;
        if (child.type !== "text") {
          visit(child);
          continue;
        }
        if (!child.value.includes("](")) continue;
        const parts = splitText(child);
        if (parts) children.splice(index, 1, ...parts);
      }
    };
    visit(tree);
  };
}

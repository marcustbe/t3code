import type { Root, RootContent } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { splitSpacedPathDestinations, type SpacedPathSegment } from "./markdownSpacedPaths.ts";

const parser = unified().use(remarkParse).use(remarkGfm);

function enclosed(segment: SpacedPathSegment): string {
  if (segment.kind === "text") return segment.value;
  // A `<…>` destination cannot hold angle brackets.
  if (/[<>]/.test(segment.url)) return segment.source;
  const title = segment.title === undefined ? "" : ` "${segment.title}"`;
  return `${segment.kind === "image" ? "!" : ""}[${segment.label}](<${segment.url}>${title})`;
}

/**
 * The Markdown with every image or link whose absolute path destination has spaces written as a
 * `<…>` destination, so renderers that follow CommonMark strictly (the mobile app's) embed it
 * instead of showing it as text. Code spans and blocks stay as written.
 */
export function encloseSpacedPathDestinations(markdown: string): string {
  if (splitSpacedPathDestinations(markdown) === null) return markdown;
  const ranges: Array<readonly [number, number]> = [];
  const visit = (node: Root | RootContent) => {
    if (node.type === "text") {
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      if (start !== undefined && end !== undefined) ranges.push([start, end]);
      return;
    }
    if (!("children" in node) || node.type === "link" || node.type === "linkReference") return;
    for (const child of node.children) visit(child);
  };
  visit(parser.parse(markdown));
  let result = "";
  let offset = 0;
  for (const [start, end] of ranges) {
    const segments = splitSpacedPathDestinations(markdown.slice(start, end));
    if (!segments) continue;
    result += markdown.slice(offset, start) + segments.map(enclosed).join("");
    offset = end;
  }
  return offset === 0 ? markdown : result + markdown.slice(offset);
}

import type { DocsSource, EnvironmentId } from "@t3tools/contracts";
import { FileTextIcon, FolderIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { firstEmoji } from "~/projectIconOptions";
import { useProjects } from "~/state/entities";

import { GhostGlyph } from "../ghost/GhostGlyph";
import { ProjectFavicon } from "../ProjectFavicon";

/** A name's leading emoji, split off so it can sit in the icon slot ("🚀 Launch" → 🚀, "Launch"). */
export function splitLeadingEmoji(name: string): { emoji: string | null; text: string } {
  const emoji = firstEmoji(name);
  if (!emoji) return { emoji: null, text: name };
  const text = name.trim().slice(emoji.length).trimStart();
  // A name that is only an emoji keeps it as its text too.
  return text ? { emoji, text } : { emoji, text: name };
}

/** An emoji drawn in an icon box; opaque, since colour emoji paint at the text colour's alpha. */
function DocsEmoji(props: { emoji: string; className?: string | undefined }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-3.5 shrink-0 items-center justify-center leading-none [container-type:size]",
        props.className,
      )}
    >
      <span className="text-[length:80cqh] leading-none text-black">{props.emoji}</span>
    </span>
  );
}

/**
 * A Docs source's icon: the project's own icon (his emoji) like the left sidebar, the Ghost mark
 * for Ghost's docs folder, and an added folder's leading emoji or a folder.
 */
export function DocsSourceIcon(props: {
  environmentId: EnvironmentId;
  source: DocsSource;
  className?: string | undefined;
}) {
  const projects = useProjects();
  const className = cn("size-3.5 shrink-0", props.className);
  if (props.source.kind === "ghost") {
    return <GhostGlyph still className={cn(className, "text-icon-muted")} />;
  }
  if (props.source.kind === "project") {
    const project = projects.find(
      (entry) =>
        entry.environmentId === props.environmentId &&
        `p-${entry.id.replaceAll("/", "_")}` === props.source.id,
    );
    if (project) return <ProjectFavicon project={project} className={className} />;
  }
  const { emoji } = splitLeadingEmoji(props.source.name);
  if (emoji) return <DocsEmoji emoji={emoji} className={props.className} />;
  return <FolderIcon className={cn(className, "text-icon-muted")} />;
}

/** The label beside a source icon: an added folder's leading emoji already shows as its icon. */
export function docsSourceLabel(source: DocsSource): string {
  return source.kind === "folder" ? splitLeadingEmoji(source.name).text : source.name;
}

/** A doc's icon: the title's leading emoji, else a page. */
export function DocIcon(props: { title: string; className?: string | undefined }) {
  const { emoji } = splitLeadingEmoji(props.title);
  if (emoji) return <DocsEmoji emoji={emoji} className={props.className} />;
  return <FileTextIcon className={cn("size-3.5 shrink-0 text-icon-muted", props.className)} />;
}

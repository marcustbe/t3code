import type { DocsSource, EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ChevronRightIcon, EllipsisIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import {
  docAbsolutePath,
  docPathInSource,
  docSourceId,
  docsEnvironment,
  useDocSummary,
} from "~/state/docs";
import { useEnvironmentQuery } from "~/state/query";

import { PREVIEW_WHITE_SURFACE_CLASS } from "../preview/previewConstants";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { DocEditor } from "./DocEditor";
import { revealInDocsTree } from "./DocsSidebar";
import { DocIcon, DocsSourceIcon, docsSourceLabel, splitLeadingEmoji } from "./DocsSourceIcon";
import { folderTreeKey, sourceTreeKey } from "./docsTree.logic";
import { useDocActions } from "./useDocActions";

/**
 * The browser address row's bar: its paddings follow Settings › Appearance › Browser padding.
 * Its line belongs to the content below (DOC_PANEL_EDGE_CLASS): drawn over the see-through bar it
 * read brighter and heavier than the chat header's line in the translucent window.
 */
export const DOC_PANEL_BAR_CLASS = cn(
  "flex h-10 min-h-10 shrink-0 items-center gap-1 bg-background px-(--browser-side-padding) pt-(--browser-top-padding) in-data-[preview-panel-mode=inline]:h-auto in-data-[preview-panel-mode=inline]:min-h-0 in-data-[preview-panel-mode=inline]:pb-(--browser-bottom-padding)",
  PREVIEW_WHITE_SURFACE_CLASS,
);

export const DOC_PANEL_EDGE_CLASS = "border-t-(length:--separator-width) border-separator";

/** The bar's crumbs hover like a tree row, not like a toolbar button. */
const DOC_PANEL_CRUMB_CLASS =
  "flex h-7 min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-1.5 text-sm text-muted-foreground outline-none hover:bg-sidebar-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70";
/** Parents give way first (down to their icon), so the doc's own title truncates last. */
const DOC_PANEL_PARENT_CRUMB_CLASS = cn(
  DOC_PANEL_CRUMB_CLASS,
  "max-w-40 min-w-7 flex-[0_100_auto]",
);

function CrumbSeparator() {
  return <ChevronRightIcon aria-hidden="true" className="size-3 shrink-0 text-icon-muted/70" />;
}

/**
 * Docs › source › folder › doc. Folders past the doc's own collapse into "…"; a parent crumb
 * shows the list with that row opened.
 */
function DocBreadcrumb(props: {
  environmentId: EnvironmentId;
  docId: string;
  title: string;
  source: DocsSource | null;
  onShowList: () => void;
}) {
  const gt = useGT();
  const folders = docPathInSource(props.docId).split("/").slice(0, -1);
  const showFolder = (depth: number) => {
    if (!props.source) return;
    const sourceId = props.source.id;
    revealInDocsTree([
      sourceTreeKey(sourceId),
      ...folders
        .slice(0, depth)
        .map((_, index) => folderTreeKey(sourceId, folders.slice(0, index + 1).join("/"))),
    ]);
    props.onShowList();
  };
  const titleText = splitLeadingEmoji(props.title).text;
  return (
    <nav aria-label={gt("Docs")} className="flex h-7 min-w-0 flex-1 items-center gap-0.5">
      <button
        type="button"
        className={cn(DOC_PANEL_CRUMB_CLASS, "shrink-0")}
        onClick={props.onShowList}
      >
        <T>Docs</T>
      </button>
      {props.source ? (
        <>
          <CrumbSeparator />
          <button
            type="button"
            className={DOC_PANEL_PARENT_CRUMB_CLASS}
            onClick={() => showFolder(0)}
          >
            <DocsSourceIcon environmentId={props.environmentId} source={props.source} />
            <span className="min-w-0 truncate">{docsSourceLabel(props.source)}</span>
          </button>
        </>
      ) : null}
      {props.source && folders.length > 1 ? (
        <>
          <CrumbSeparator />
          <button
            type="button"
            className={cn(DOC_PANEL_CRUMB_CLASS, "shrink-0")}
            aria-label={folders.slice(0, -1).join(" / ")}
            onClick={() => showFolder(folders.length - 1)}
          >
            …
          </button>
        </>
      ) : null}
      {props.source && folders.length > 0 ? (
        <>
          <CrumbSeparator />
          <button
            type="button"
            className={cn(DOC_PANEL_PARENT_CRUMB_CLASS, "min-w-12")}
            onClick={() => showFolder(folders.length)}
          >
            <span className="min-w-0 truncate">{folders.at(-1)}</span>
          </button>
        </>
      ) : null}
      <CrumbSeparator />
      <span
        aria-current="page"
        className="flex h-7 min-w-0 flex-[0_1_auto] items-center gap-1.5 px-1.5 text-sm font-medium text-foreground"
      >
        <DocIcon title={props.title} />
        <span className="min-w-0 truncate">{titleText}</span>
      </span>
    </nav>
  );
}

/**
 * A doc in the right panel: a see-through bar like the browser's address row over a solid sheet,
 * so the page reads as paper while the panel chrome keeps the window's glass.
 */
export function DocPanel(props: {
  environmentId: EnvironmentId;
  docId: string;
  /** The chat this panel belongs to; quotes from the doc go to its composer (else the last chat). */
  quoteThreadRef?: ScopedThreadRef;
  onShowList: () => void;
  onRenamed: (newId: string) => void;
  /** Shows another note in this tab (a `[[link]]` was clicked). */
  onOpenDoc: (id: string) => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const doc = useDocSummary(props.environmentId, props.docId) ?? null;
  const source =
    useEnvironmentQuery(docsEnvironment.sources(props.environmentId)).data?.sources.find(
      (entry) => entry.id === docSourceId(props.docId),
    ) ?? null;
  const title = doc?.title ?? (props.docId.split("/").pop() ?? props.docId).replace(/\.md$/i, "");
  const { deleteDoc, openWikiLink } = useDocActions(props.environmentId);
  const openAsPage = () => void navigate({ to: "/docs/$docId", params: { docId: props.docId } });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div data-doc-sheet="" className={DOC_PANEL_BAR_CLASS}>
        <DocBreadcrumb
          environmentId={props.environmentId}
          docId={props.docId}
          title={title}
          source={source}
          onShowList={props.onShowList}
        />
        <Menu>
          <MenuTrigger
            render={<Button size="icon-xs" variant="ghost" aria-label={gt("Doc actions")} />}
          >
            <EllipsisIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem onClick={openAsPage}>
              <T>Open as page</T>
            </MenuItem>
            <MenuItem
              disabled={!source}
              onClick={() =>
                source && void navigator.clipboard?.writeText(docAbsolutePath(source, props.docId))
              }
            >
              <T>Copy path</T>
            </MenuItem>
            <MenuSeparator />
            <MenuItem
              variant="destructive"
              disabled={!doc}
              onClick={() => {
                if (doc) void deleteDoc(doc).then((deleted) => deleted && props.onClose());
              }}
            >
              <T>Delete</T>
            </MenuItem>
          </MenuPopup>
        </Menu>
      </div>
      <div data-doc-sheet="" className={cn("min-h-0 flex-1 overflow-y-auto", DOC_PANEL_EDGE_CLASS)}>
        <DocEditor
          environmentId={props.environmentId}
          docId={props.docId}
          variant="panel"
          quoteThreadRef={props.quoteThreadRef ?? null}
          onRenamed={props.onRenamed}
          onDeleted={props.onClose}
          onOpenWikiLink={(target) => void openWikiLink(props.docId, target, props.onOpenDoc)}
        />
      </div>
    </div>
  );
}

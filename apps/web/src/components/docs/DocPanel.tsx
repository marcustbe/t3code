import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ChevronRightIcon, EllipsisIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { docAbsolutePath, docSourceId, docsEnvironment, useDocSummary } from "~/state/docs";
import { useEnvironmentQuery } from "~/state/query";

import { PREVIEW_WHITE_SURFACE_CLASS } from "../preview/previewConstants";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { DocEditor } from "./DocEditor";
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

/** The bar's "Docs" crumb hovers like a tree row, not like a toolbar button. */
const DOC_PANEL_CRUMB_CLASS =
  "flex h-7 cursor-pointer items-center rounded-lg px-1.5 text-sm text-muted-foreground outline-none hover:bg-sidebar-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70";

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
        <nav aria-label={gt("Docs")} className="flex h-7 min-w-0 flex-1 items-center gap-0.5">
          <button type="button" className={DOC_PANEL_CRUMB_CLASS} onClick={props.onShowList}>
            <T>Docs</T>
          </button>
          <ChevronRightIcon aria-hidden="true" className="size-3.5 shrink-0 text-icon-muted" />
          <span className="min-w-0 truncate px-1.5 text-sm font-medium text-foreground">
            {title}
          </span>
        </nav>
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

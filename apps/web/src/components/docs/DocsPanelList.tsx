import type { EnvironmentId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { PlusIcon } from "lucide-react";

import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { DOC_PANEL_BAR_CLASS, DOC_PANEL_EDGE_CLASS } from "./DocPanel";
import { cn } from "~/lib/utils";
import { DocsSidebar } from "./DocsSidebar";
import { useDocActions } from "./useDocActions";

/** The right panel's Docs tab: the folders tree; the picked note replaces this tab. */
export function DocsPanelList(props: {
  environmentId: EnvironmentId;
  onOpen: (id: string) => void;
}) {
  const gt = useGT();
  const { createDoc } = useDocActions(props.environmentId);
  const newDoc = async () => {
    const id = await createDoc();
    if (id) props.onOpen(id);
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div data-doc-sheet="" className={DOC_PANEL_BAR_CLASS}>
        <span className="flex h-7 min-w-0 flex-1 items-center px-1.5 text-sm font-medium text-foreground">
          <T>Docs</T>
        </span>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button size="icon-xs" variant="ghost" onClick={newDoc} aria-label={gt("New doc")} />
            }
          >
            <PlusIcon />
          </TooltipTrigger>
          <TooltipPopup>
            <T>New doc</T>
          </TooltipPopup>
        </Tooltip>
      </div>
      <div
        data-doc-sheet=""
        className={cn(
          "min-h-0 flex-1 overflow-y-auto p-(--browser-side-padding)",
          DOC_PANEL_EDGE_CLASS,
        )}
      >
        <DocsSidebar
          environmentId={props.environmentId}
          currentDocId={null}
          onOpenDoc={props.onOpen}
        />
      </div>
    </div>
  );
}

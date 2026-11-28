import type { EnvironmentId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { PanelLeftIcon } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { isElectron } from "~/env";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { workspaceAreaProps } from "~/lib/workspaceFocus";

import { Button } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { DocsSidebar } from "./DocsSidebar";

const SIDEBAR_OPEN_KEY = "ghost.docs.sidebarOpen";

/** The Docs pages: header, the folders tree on the left, and the page beside it. */
export function DocsLayout(props: {
  environmentId: EnvironmentId | null;
  currentDocId: string | null;
  areaLabel: string;
  header: ReactNode;
  children: ReactNode;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const [open, setOpen] = useLocalStorage(SIDEBAR_OPEN_KEY, true, Schema.Boolean);
  const contentArea = workspaceAreaProps("docs", 1, props.areaLabel);
  const toggleLabel = open ? gt("Hide folders") : gt("Show folders");
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div {...contentArea} className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b border-border">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={toggleLabel}
                  aria-pressed={open}
                  onClick={() => setOpen(!open)}
                />
              }
            >
              <PanelLeftIcon />
            </TooltipTrigger>
            <TooltipPopup>{toggleLabel}</TooltipPopup>
          </Tooltip>
          {props.header}
        </WorkspacePageHeader>
        <div data-doc-sheet="" className="flex min-h-0 flex-1">
          {open && props.environmentId ? (
            <aside className="w-72 shrink-0 overflow-y-auto px-2 pt-3 pb-6">
              <DocsSidebar
                environmentId={props.environmentId}
                currentDocId={props.currentDocId}
                onOpenDoc={(id) => void navigate({ to: "/docs/$docId", params: { docId: id } })}
              />
            </aside>
          ) : null}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">{props.children}</div>
        </div>
      </div>
    </SidebarInset>
  );
}

import { Link, useLocation } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { type ComponentProps, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";

import { cn } from "~/lib/utils";
import { useClientSettings } from "../../hooks/useSettings";
import { SECTION_LABEL_HOVER, SectionChevron } from "../ui/collapsible-section-header";
import { SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { AddProjectSymbol, NewChatSymbol, RoutinesSymbol, SearchSymbol } from "./SidebarSymbols";

export interface SidebarThreadHeaderProps {
  hasProjects: boolean;
  projectScope: ReactNode;
  doneExpanded: boolean;
  onToggleDone: () => void;
  onNewProject: () => void;
  onNewThread: (event: ReactMouseEvent) => void;
  newThreadDisabled: boolean;
  newThreadShortcutLabel: string | null | undefined;
  onSearch: () => void;
  searchShortcutLabel: string | null | undefined;
  onNavigate: () => void;
}

export function SidebarThreadHeader({
  hasProjects,
  projectScope,
  doneExpanded,
  onToggleDone,
  onNewProject,
  onNewThread,
  newThreadDisabled,
  newThreadShortcutLabel,
  onSearch,
  searchShortcutLabel,
  onNavigate,
}: SidebarThreadHeaderProps) {
  const gt = useGT();
  const sectionHover = useClientSettings((settings) => settings.sidebarSectionHover);
  const routinesActive = useLocation({ select: (location) => location.pathname === "/routines" });
  const newThreadLabel = newThreadShortcutLabel
    ? gt`New thread (${{ shortcut: newThreadShortcutLabel }})`
    : gt`New thread`;

  // Laid out after his Figma (node 21:1129): New, Routines and Search rows (Docs opens from ⌘K
  // and the right panel), then the list toolbar
  // with the "Done" heading left and the project filter / add project right.
  return (
    <div className="isolate flex flex-col">
      {/* 2px between rows, the chat list's spacing (gap-px + pb-px), so hover greys don't touch. */}
      <ul className="flex w-full min-w-0 flex-col gap-0.5">
        <SidebarMenuItem>
          <SidebarMenuButton
            size="nav"
            variant="nav"
            disabled={newThreadDisabled}
            onClick={onNewThread}
            title={newThreadLabel}
          >
            <NewChatSymbol />
            <span>
              <T context="sidebar row, starts a new chat">New</T>
            </span>
          </SidebarMenuButton>
        </SidebarMenuItem>
        <SidebarMenuItem>
          <SidebarMenuButton
            size="nav"
            variant="nav"
            isActive={routinesActive}
            render={<Link to="/routines" onClick={onNavigate} />}
          >
            <RoutinesSymbol />
            <span>
              <T>Routines</T>
            </span>
          </SidebarMenuButton>
        </SidebarMenuItem>
        {/* Search opens the ⌘K palette, which searches threads, projects and commands. */}
        <SidebarMenuItem>
          <div>
            <SidebarMenuButton
              size="nav"
              variant="nav"
              onClick={onSearch}
              title={
                searchShortcutLabel ? gt`Search (${{ shortcut: searchShortcutLabel }})` : gt`Search`
              }
            >
              <SearchSymbol />
              <span>
                <T>Search</T>
              </span>
            </SidebarMenuButton>
          </div>
        </SidebarMenuItem>
      </ul>
      {/* 20px from the Search icon to the toolbar icons, 6px less like the gap above New. "Done" heads
          the chats that need nothing from the agent; Working and Settled follow below the list. */}
      <div className="mt-2 -mb-1 flex items-center justify-between px-0.75">
        {/* Starts 8px into the rows like the shelf headers' labels; folds the finished chats. Its
            click area runs right up to the project filter's hover square (flex-1, no gap); the label
            brightens on hover, plus the row grey with Header hover on; the chevron always shows. */}
        <button
          type="button"
          aria-expanded={doneExpanded}
          onClick={onToggleDone}
          data-testid="sidebar-done-shelf-toggle"
          className={`-ms-0.75 flex h-6.5 min-w-0 flex-1 cursor-pointer items-center justify-start gap-1 rounded-lg ps-2 pe-2 text-xs font-medium text-sidebar-muted-foreground ${SECTION_LABEL_HOVER} ${sectionHover ? "hover:bg-sidebar-row-hover" : ""} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70`}
        >
          <T context="sidebar section of finished chats">Done</T>
          <SectionChevron expanded={doneExpanded} />
        </button>
        {/* Two 24px hover squares 2px apart (his ask: closer, same size). Pulled 1px out so the
            add-project icon's ink still ends on the rows' right line, like the times; h-7 keeps the
            toolbar's height from the old 28px buttons. */}
        <div className="-me-px flex h-7 items-center gap-0.5">
          {hasProjects ? projectScope : null}
          <SidebarHeaderIconButton label={gt`Add project`} onClick={onNewProject}>
            <AddProjectSymbol />
          </SidebarHeaderIconButton>
        </div>
      </div>
    </div>
  );
}

export function SidebarHeaderIconButton({
  label,
  tooltip = label,
  className,
  children,
  ...rest
}: {
  label: string;
  tooltip?: ReactNode;
  className?: string | undefined;
  children?: ReactNode;
} & Omit<ComponentProps<"button">, "children" | "className" | "aria-label">) {
  return (
    <SharedTooltipTrigger
      render={
        // A plain 24px square (the grey is the whole button): the menu button's icon size drew a
        // 24px grey inside a 28px box, so the filter and add-project greys sat 4px apart.
        <button
          type="button"
          aria-label={label}
          {...rest}
          className={cn(
            "relative inline-flex size-6 shrink-0 cursor-pointer not-pointer-fine:overflow-visible items-center justify-center rounded-md text-(--sidebar-icon-color) outline-hidden ring-ring hover:bg-sidebar-row-selected hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-64 [&>svg]:shrink-0",
            className,
          )}
        />
      }
      label={tooltip}
    >
      {children}
      <span
        aria-hidden
        className="absolute left-1/2 top-1/2 -z-10 size-[max(100%,3rem)] -translate-1/2 pointer-fine:hidden"
      />
    </SharedTooltipTrigger>
  );
}

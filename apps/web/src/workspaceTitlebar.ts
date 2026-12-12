// Eases on the sidebar's own curve so the title moves with the sidebar edge; tracks the gap
// without animating during a drag. A macOS thread pop-out has no sidebar, so its title bar
// starts after the native window buttons.
export const COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS =
  "[[data-panel-animations=true]_&]:motion-safe:transition-[padding-left] [[data-panel-animations=true]_&]:motion-safe:duration-(--panel-animation-duration) [[data-panel-animations=true]_&]:motion-safe:ease-(--sidebar-ease) [[data-popout-window-buttons]_&]:pl-[var(--desktop-window-controls-inset,90px)] [[data-sidebar-state=collapsed]:not([data-sidebar-drag-state=expanded])_&]:pl-[var(--workspace-titlebar-content-left)] [[data-sidebar-drag-state=collapsed]_&]:pl-[var(--workspace-titlebar-content-left)] max-md:[[data-sidebar-state=expanded]_&]:pl-[var(--workspace-titlebar-content-left)] [[data-sidebar-drag-state]_&]:transition-none!";

// The inset eases on the sidebar's own curve and duration, so the title moves with the sidebar edge
// in one motion; a different curve made the two drift apart mid-collapse.
// It matches the sidebar gap during a drag, before pointer-up commits its visibility, and doesn't
// animate while dragging.
export const COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS =
  "[[data-panel-animations=true]_&]:motion-safe:transition-[padding-left] [[data-panel-animations=true]_&]:motion-safe:duration-(--panel-animation-duration) [[data-panel-animations=true]_&]:motion-safe:ease-(--sidebar-ease) [[data-sidebar-state=collapsed]:not([data-sidebar-drag-state=expanded])_&]:pl-[var(--workspace-titlebar-content-left)] [[data-sidebar-drag-state=collapsed]_&]:pl-[var(--workspace-titlebar-content-left)] max-md:[[data-sidebar-state=expanded]_&]:pl-[var(--workspace-titlebar-content-left)] [[data-sidebar-drag-state]_&]:transition-none!";

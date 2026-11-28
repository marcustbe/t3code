import { X } from "lucide-react";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";

interface PanelTabCloseButtonProps {
  label: string;
  onClick: () => void;
  tooltip?: string;
}

/** A tab's close X at its right end, shown while the tab is hovered or the X has focus. */
export function PanelTabCloseButton({ label, onClick, tooltip }: PanelTabCloseButtonProps) {
  const button = (
    <button
      type="button"
      // The row grey stacks on the tab's own grey, so the square reads darker; `muted` was near-white.
      // It keeps its slot while hidden, so hovering never shifts the title or the tabs beside it.
      className="cursor-pointer flex size-4 shrink-0 items-center justify-center rounded-sm opacity-0 hover:bg-sidebar-row-selected focus-visible:opacity-100 group-hover/tab:opacity-100"
      aria-label={label}
      onClick={onClick}
    >
      <X className="size-3" />
    </button>
  );

  if (!tooltip) return button;

  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipPopup>{tooltip}</TooltipPopup>
    </Tooltip>
  );
}

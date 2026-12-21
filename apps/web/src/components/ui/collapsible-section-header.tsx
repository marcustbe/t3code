import type { ComponentProps, ReactNode } from "react";
import { SECTION_CHEVRON_IS_SF, SectionChevronSymbol } from "../sidebar/SidebarSymbols";
import { cn } from "../../lib/utils";
import { observeVisibleAnimation } from "../../lib/visibleAnimation";
import { ActivityShimmerOverlay } from "../chat/TimelineRowParts";

const tones = {
  muted: { label: "text-sidebar-muted-foreground", line: "bg-sidebar-border/50" },
  emphasized: { label: "text-sidebar-foreground/80", line: "bg-sidebar-foreground/25" },
  accent: { label: "text-primary", line: "bg-primary/50" },
} as const;

export function CollapsibleSectionHeader({
  children,
  expanded,
  tone = "muted",
  variant = "default",
  accessory,
  chevronAfterLabel = false,
  hoverBackground = false,
  shimmer = false,
  ...buttonProps
}: Omit<ComponentProps<"button">, "className" | "style" | "aria-expanded"> & {
  expanded: boolean;
  tone?: keyof typeof tones;
  variant?: "default" | "panel";
  accessory?: ReactNode;
  /** Sidebar shelves: the chevron sits right after the label instead of on the right edge. */
  chevronAfterLabel?: boolean;
  /** Sidebar shelves: the row hover grey as well (Sidebar filter menu › Header hover). */
  hoverBackground?: boolean;
  /** Sidebar shelves (Working while something runs): label and chevron shimmer, on a darker base. */
  shimmer?: boolean;
}) {
  return (
    <button
      {...buttonProps}
      type="button"
      aria-expanded={expanded}
      className={cn(
        "flex w-full cursor-pointer items-center gap-2 rounded-lg text-left font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
        // Sidebar shelves (Done, Working, Settled): the label brightens, plus the row grey when on.
        chevronAfterLabel ? tone === "muted" && SECTION_LABEL_HOVER : "hover:bg-sidebar-row-hover",
        chevronAfterLabel && hoverBackground && "hover:bg-sidebar-row-hover",
        // The label starts 8px in so its first glyph lines up with the footer's gear below.
        // Sidebar shelves hover 26px tall, 4px under the 30px chat rows (his ask: 30px read too tall).
        variant === "panel" ? "h-8 ps-2 pe-2.5 text-xs" : "h-6.5 ps-2 pe-2.5 text-xs",
        tones[tone].label,
      )}
    >
      {chevronAfterLabel && shimmer ? (
        <span
          ref={observeVisibleAnimation}
          className="relative flex min-w-0 shrink-0 items-center gap-1 text-sidebar-foreground/45"
        >
          {children}
          <SectionChevron expanded={expanded} />
          <ActivityShimmerOverlay>
            <span className="flex items-center gap-1">
              {children}
              <SectionChevron expanded={expanded} />
            </span>
          </ActivityShimmerOverlay>
        </span>
      ) : chevronAfterLabel ? (
        <span className="flex min-w-0 shrink-0 items-center gap-1">
          {children}
          <SectionChevron expanded={expanded} />
        </span>
      ) : (
        <span className="min-w-0 truncate">{children}</span>
      )}
      <span
        aria-hidden
        // A header with a trailing count drops its rule so it doesn't read as a leader.
        className={cn("h-px min-w-2 flex-1", tones[tone].line, accessory && "invisible")}
      />
      {accessory}
      {chevronAfterLabel ? null : (
        // Glyph-wide box so the chevron's tip sits on the row's right inset.
        <SectionChevronSymbol
          className={cn(
            "transition-transform",
            SECTION_CHEVRON_IS_SF
              ? cn("h-2 w-[4.5px]", expanded ? "-rotate-90" : "rotate-180")
              : // Lucide's chevron sits mid-box: pulled out 2px less than the rows' 12px line, so
                // it keeps some room inside the hover's right edge.
                expanded
                ? "-me-0.5"
                : "-me-1 -rotate-90",
          )}
        />
      )}
    </button>
  );
}

/** Sidebar shelf labels (Done, Working, Settled) light up toward the foreground on hover. */
export const SECTION_LABEL_HOVER =
  "transition-colors duration-100 hover:text-sidebar-foreground motion-reduce:transition-none";

/** The shelf chevron for a header that puts it right after its label: down open, right closed.
 *  Always visible; it turns in 120ms on collapse/expand (transform only, off for reduced motion). */
export function SectionChevron({ expanded }: { expanded: boolean }) {
  return (
    <SectionChevronSymbol
      aria-hidden
      className={cn(
        "shrink-0 transition-transform duration-[120ms] ease-out motion-reduce:transition-none",
        SECTION_CHEVRON_IS_SF
          ? cn("h-2 w-[4.5px]", expanded ? "-rotate-90" : "-rotate-180")
          : !expanded && "-rotate-90",
      )}
    />
  );
}

export function SectionHeaderStatus({ children }: { children: ReactNode }) {
  return (
    <span className="shrink-0 text-3xs leading-none text-destructive-foreground">{children}</span>
  );
}

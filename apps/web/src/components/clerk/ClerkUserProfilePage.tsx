import { T } from "gt-react";
import { RefreshIcon } from "~/components/ui/refresh-icon";

import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import { SettingsGroup } from "../settings/SettingsGroup";
import { useSettingsSearchTarget } from "../settings/settingsLayout";
import { Button } from "../ui/button";

export function ClerkUserProfilePage({
  action,
  children,
  className,
  description,
  id,
  title,
}: {
  readonly action?: ReactNode;
  /** Settings › Account scrolls here when its hash names this id. */
  readonly id?: string;
  readonly children: ReactNode;
  readonly className?: string;
  readonly description?: ReactNode;
  readonly title: ReactNode;
}) {
  const targetRef = useSettingsSearchTarget<HTMLDivElement>(id);
  return (
    <div id={id} ref={targetRef} className={cn("w-full min-w-0 text-foreground", className)}>
      <header className="flex flex-col gap-3 pb-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:pr-8">
        <div className="min-w-0">
          <h2 className="text-base leading-6 font-semibold">{title}</h2>
          {description ? (
            <p className="mt-1 max-w-[34rem] text-xs leading-4.5 text-muted-foreground sm:min-h-9">
              {description}
            </p>
          ) : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </header>

      <div className="flex flex-col gap-6">{children}</div>
    </div>
  );
}

/** A titled grey group, like a Settings section: the title sits above, rows are divided inside. */
export function ClerkUserProfileSection({
  children,
  list = false,
  title,
}: {
  readonly children: ReactNode;
  readonly list?: boolean;
  readonly title: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="px-3 text-sm leading-5 font-semibold text-foreground">{title}</h3>
      <SettingsGroup role={list ? "list" : undefined}>{children}</SettingsGroup>
    </section>
  );
}

export function ClerkUserProfileRefreshButton({
  className,
  disabled = false,
  isPending,
  onClick,
}: {
  readonly className?: string;
  readonly disabled?: boolean;
  readonly isPending: boolean;
  readonly onClick: () => void;
}) {
  return (
    <Button
      size="sm"
      variant="outline"
      className={className}
      disabled={disabled || isPending}
      onClick={onClick}
    >
      <RefreshIcon aria-hidden="true" size="sm" refreshing={isPending} />
      <T>Refresh</T>
    </Button>
  );
}

export function ClerkUserProfileRow({
  children,
  className,
  icon,
}: {
  readonly children: ReactNode;
  readonly className?: string;
  readonly icon: ReactNode;
}) {
  return (
    <div role="listitem" className={cn("px-3 py-3", className)}>
      <div className="flex items-start gap-3">
        <div
          aria-hidden="true"
          className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-muted/32 text-muted-foreground"
        >
          {icon}
        </div>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}

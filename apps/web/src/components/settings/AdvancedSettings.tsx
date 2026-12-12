import { createContext, type ReactNode, use } from "react";

const AdvancedSettingsOpenContext = createContext(true);

/**
 * False inside a collapsed fold that keeps its rows mounted, so a row can pause background work.
 * Ghost has no folds, so rows are always shown and this stays true.
 */
export const useAdvancedSettingsOpen = () => use(AdvancedSettingsOpenContext);

/**
 * Ghost shows every setting in place: no row hides behind an "Advanced" fold. Kept only so
 * upstream panels that still wrap rows in it render them as ordinary rows of their section.
 */
export function AdvancedSettings({
  children,
}: {
  readonly targetIds?: ReadonlyArray<string>;
  /** Upstream's fold keeps rows mounted once opened; rows here are always mounted. */
  readonly keepsState?: boolean;
  readonly children: ReactNode;
}) {
  return <>{children}</>;
}

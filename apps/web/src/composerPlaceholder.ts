import { msg, useMessages } from "gt-react";

import { useClientSettings } from "./hooks/useSettings";

export const DEFAULT_COMPOSER_PLACEHOLDER = msg("Make it do anything");

/** The composer's empty-prompt text: Settings › Appearance › Composer placeholder, else the default. */
export function useComposerPlaceholder(): string {
  const m = useMessages();
  const custom = useClientSettings((settings) => settings.composerPlaceholder).trim();
  return custom.length > 0 ? custom : m(DEFAULT_COMPOSER_PLACEHOLDER);
}

import { createContext } from "react";

/**
 * Set around Markdown that previews a question's option: media there is small, and a clip shows
 * its name only when the option holds several, since the option's own label is right above it.
 */
export const OptionPreviewContext = createContext<{ readonly nameClips: boolean } | null>(null);

export function optionPreviewMedia(preview: string) {
  return { nameClips: preview.split("![").length > 2 };
}

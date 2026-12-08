import {
  isAttachmentOnlyBootstrapPrompt,
  replaceComposerContextReferences,
} from "./composerContextReferences.ts";

/** Longest preview a thread shell carries; the sidebar truncates it to one line anyway. */
export const THREAD_MESSAGE_PREVIEW_MAX_LENGTH = 100;

/** Characters read from storage before cleanup: room for context links that collapse to a label. */
export const THREAD_MESSAGE_PREVIEW_SOURCE_LENGTH = 600;

/**
 * One plain line for a thread row: the message with context chips as their labels, no
 * Ultrathink prefix and whitespace collapsed, capped so shell rows stay small. Null when
 * nothing readable is left (an attachment-only message, say).
 */
export function threadMessagePreview(text: string | null | undefined): string | null {
  if (text == null || isAttachmentOnlyBootstrapPrompt(text)) return null;
  const line = replaceComposerContextReferences(
    text.replace(/^Ultrathink:\s*/i, ""),
    (reference) => reference.label,
  )
    // A link cut off by the storage read keeps only its label.
    .replace(/!?\[([^\]\n]*)\]\(t3-context:[^)]*$/, "$1")
    .replace(/\s+/g, " ")
    .trim();
  if (line.length === 0) return null;
  return line.length > THREAD_MESSAGE_PREVIEW_MAX_LENGTH
    ? line.slice(0, THREAD_MESSAGE_PREVIEW_MAX_LENGTH).trimEnd()
    : line;
}

import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { AssistantCitation, ScopedThreadRef } from "@t3tools/contracts";

import type { AssistantCitationSourceAnchor } from "./assistantTextSelection";

import { formatAssistantCitationForComposer } from "../composer-logic";
import { useComposerDraftStore } from "../composerDraftStore";

// A doc in a chat's side panel quotes into that chat; the full Docs page has no composer, so it
// quotes into the last chat that was open.
type ComposerQuoteHandler = (
  citation: AssistantCitation,
  sourceAnchor: AssistantCitationSourceAnchor,
) => boolean;

const composerHandlers = new Map<string, ComposerQuoteHandler>();
let lastChat: ScopedThreadRef | null = null;

export function registerComposerQuoteTarget(
  threadRef: ScopedThreadRef,
  handler: ComposerQuoteHandler,
): () => void {
  const key = scopedThreadKey(threadRef);
  composerHandlers.set(key, handler);
  lastChat = threadRef;
  return () => {
    if (composerHandlers.get(key) === handler) composerHandlers.delete(key);
  };
}

export function lastChatForDocQuotes(): ScopedThreadRef | null {
  return lastChat;
}

/** At the caret when that chat is on screen, otherwise at the end of its saved draft. */
export function quoteIntoChat(
  threadRef: ScopedThreadRef,
  citation: AssistantCitation,
  sourceAnchor: AssistantCitationSourceAnchor,
): boolean {
  const handler = composerHandlers.get(scopedThreadKey(threadRef));
  if (handler) return handler(citation, sourceAnchor);
  const store = useComposerDraftStore.getState();
  const prompt = store.getComposerDraft(threadRef)?.prompt ?? "";
  const separator = prompt === "" || /\s$/.test(prompt) ? "" : " ";
  store.setPrompt(
    threadRef,
    `${prompt}${separator}${formatAssistantCitationForComposer(citation)}`,
  );
  return true;
}

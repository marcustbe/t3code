import { MessageId, type EnvironmentId, type ScopedThreadRef } from "@t3tools/contracts";
import { createAssistantTextSelector } from "@t3tools/shared/assistantCitations";
import type { Editor } from "@tiptap/core";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { lastChatForDocQuotes, quoteIntoChat } from "~/lib/docQuotes";
import { docAbsolutePath, docsEnvironment, docSourceId } from "~/state/docs";
import { useEnvironmentQuery } from "~/state/query";

import {
  AssistantSelectionToolbar,
  type CapturedCitationSelection,
} from "../chat/AssistantSelectionToolbar";
import { toastManager } from "../ui/toast";

/** The chat's Cite button over a doc: quotes the selection into a chat's composer. */
export function DocQuoteToolbar({
  editor,
  viewport,
  environmentId,
  docId,
  quoteThreadRef,
}: {
  editor: Editor;
  viewport: HTMLElement | null;
  environmentId: EnvironmentId;
  docId: string;
  /** The chat whose side panel shows the doc; the full page quotes into the last open chat. */
  quoteThreadRef: ScopedThreadRef | null;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const source =
    useEnvironmentQuery(docsEnvironment.sources(environmentId)).data?.sources.find(
      (entry) => entry.id === docSourceId(docId),
    ) ?? null;
  const docPath = source ? docAbsolutePath(source, docId) : undefined;

  const capture = useStableCallback(
    (_viewport: HTMLElement, selection: Selection | null): CapturedCitationSelection | null => {
      const target = quoteThreadRef ?? lastChatForDocQuotes();
      if (!target || !selection || selection.isCollapsed || selection.rangeCount !== 1) return null;
      const range = selection.getRangeAt(0).cloneRange();
      const { view, state } = editor;
      if (!view.dom.contains(range.startContainer) || !view.dom.contains(range.endContainer)) {
        return null;
      }
      const from = view.posAtDOM(range.startContainer, range.startOffset);
      const to = view.posAtDOM(range.endContainer, range.endOffset);
      if (to <= from) return null;
      const doc = state.doc;
      const text = doc.textBetween(0, doc.content.size, "\n", " ");
      const quote = doc.textBetween(from, to, "\n", " ");
      // A selection that starts on a block boundary leaves out the separator before it.
      let start = doc.textBetween(0, from, "\n", " ").length;
      if (text.slice(start, start + quote.length) !== quote) start += 1;
      if (text.slice(start, start + quote.length) !== quote) return null;
      const selector = createAssistantTextSelector(text, start, start + quote.length);
      if (!selector) return null;
      return {
        source: view.dom,
        range,
        citation: {
          version: 1,
          environmentId: target.environmentId,
          threadId: target.threadId,
          messageId: MessageId.make("doc"),
          ...selector,
          docId,
          ...(docPath ? { docPath } : {}),
        },
      };
    },
  );

  return (
    <AssistantSelectionToolbar
      viewport={viewport}
      capture={capture}
      focusOnTab={false}
      onCite={(citation, sourceAnchor) => {
        const target = quoteThreadRef ?? lastChatForDocQuotes();
        if (!target || !quoteIntoChat(target, citation, sourceAnchor)) return false;
        if (!quoteThreadRef) {
          toastManager.add({
            type: "success",
            title: gt("Quoted in your last chat"),
            actionProps: {
              children: gt("Open chat"),
              onClick: () =>
                void navigate({
                  to: "/$environmentId/$threadId",
                  params: { environmentId: target.environmentId, threadId: target.threadId },
                }),
            },
          });
        }
        return true;
      }}
    />
  );
}

import { RegistryContext } from "@effect/atom-react";
import type { DocSummary, EnvironmentId } from "@t3tools/contracts";
import { msg } from "gt-react";
import { useContext } from "react";

import { m } from "~/i18n/messages";
import { useAtomCommand } from "~/state/use-atom-command";
import { docFolderId, docSiblingsAtomFor, docSourceId, docsEnvironment } from "~/state/docs";

import { stackedThreadToast, toastManager } from "../ui/toast";
import { resolveWikiLink } from "./docsTree.logic";

function joinDocPath(docsDir: string, id: string): string {
  return `${docsDir.replace(/[\\/]+$/, "")}/${id}`;
}

/** Create, delete (with undo) and copy-path actions shared by the Docs page and doc views. */
export function useDocActions(environmentId: EnvironmentId | null) {
  const registry = useContext(RegistryContext);
  const create = useAtomCommand(docsEnvironment.create, { reportFailure: true });
  const remove = useAtomCommand(docsEnvironment.delete, { reportFailure: true });
  const restore = useAtomCommand(docsEnvironment.restore, { reportFailure: true });

  /** `folder` is a doc id prefix (`@p-1/notes`); Ghost's docs folder when left out. */
  const createDoc = async (folder?: string, title?: string): Promise<string | null> => {
    if (!environmentId) return null;
    const result = await create({
      environmentId,
      input: { ...(folder ? { folder } : {}), ...(title ? { title } : {}) },
    });
    return result._tag === "Success" ? result.value.id : null;
  };

  const deleteDoc = async (doc: Pick<DocSummary, "id" | "title">): Promise<boolean> => {
    if (!environmentId) return false;
    const result = await remove({ environmentId, input: { id: doc.id } });
    if (result._tag !== "Success") return false;
    const { trashedId } = result.value;
    toastManager.add(
      stackedThreadToast({
        type: "success",
        title: m(msg("Deleted “{title}”", { title: doc.title })),
        actionProps: {
          children: m(msg("Undo")),
          onClick: () => {
            void restore({ environmentId, input: { trashedId } });
          },
        },
        data: { hideCopyButton: true },
      }),
    );
    return true;
  };

  const copyDocPath = (docsDir: string, id: string) => {
    void navigator.clipboard?.writeText(joinDocPath(docsDir, id));
  };

  /** Opens the note a `[[link]]` in `fromDocId` names, creating it beside that note if missing. */
  const openWikiLink = async (fromDocId: string, target: string, open: (id: string) => void) => {
    if (!environmentId) return;
    const docs = registry.get(docSiblingsAtomFor(environmentId, fromDocId)) ?? [];
    const found = resolveWikiLink(docs, target, fromDocId);
    if (found) return open(found.id);
    const folder = fromDocId.split("/").slice(0, -1).join("/");
    const id = await createDoc(folder || docFolderId(docSourceId(fromDocId), ""), target);
    if (id) open(id);
  };

  return { createDoc, deleteDoc, copyDocPath, openWikiLink };
}

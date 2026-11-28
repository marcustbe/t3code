import type { DocSummary } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { EllipsisIcon, FileTextIcon, PlusIcon } from "lucide-react";

import { useDocsList } from "~/state/docs";
import { usePrimaryEnvironmentId } from "~/state/environments";

import { RelativeMessageTime } from "../chat/TimelineRowParts";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { DocsLayout } from "./DocsLayout";
import { useDocActions } from "./useDocActions";

/** The sidebar's Docs page: every Ghost doc, newest first. */
export function DocsPage() {
  const gt = useGT();
  const navigate = useNavigate();
  const environmentId = usePrimaryEnvironmentId();
  const list = useDocsList(environmentId);
  const { createDoc, deleteDoc, copyDocPath } = useDocActions(environmentId);

  const openDoc = (id: string) => void navigate({ to: "/docs/$docId", params: { docId: id } });
  const newDoc = async () => {
    const id = await createDoc();
    if (id) openDoc(id);
  };

  return (
    <DocsLayout
      environmentId={environmentId}
      currentDocId={null}
      areaLabel={gt("Docs")}
      header={
        <>
          <WorkspaceBreadcrumb ariaLabel={gt("Docs")}>
            <WorkspaceBreadcrumbItem current className="truncate">
              <h1 className="truncate">
                <T>Docs</T>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          <div className="ms-auto flex items-center">
            <Button size="sm" variant="ghost" disabled={!environmentId} onClick={newDoc}>
              <PlusIcon />
              <T>New doc</T>
            </Button>
          </div>
        </>
      }
    >
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
        <div className="mx-auto w-full max-w-[45rem] px-4 py-6">
          {list === null ? null : list.docs.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-24 text-center">
              <FileTextIcon className="size-6 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                <T>
                  No docs yet. Start one, or ask Ghost to write a draft and it will show up here.
                </T>
              </p>
              <Button size="sm" variant="outline" disabled={!environmentId} onClick={newDoc}>
                <PlusIcon />
                <T>New doc</T>
              </Button>
            </div>
          ) : (
            <ul className="flex flex-col gap-0.5" data-testid="docs-list">
              {list.docs.map((doc) => (
                <DocRow
                  key={doc.id}
                  doc={doc}
                  updatedAt={doc.updatedAt}
                  onOpen={() => openDoc(doc.id)}
                  onCopyPath={() => copyDocPath(list.docsDir, doc.id)}
                  onDelete={() => void deleteDoc(doc)}
                />
              ))}
            </ul>
          )}
          {list && list.docs.length > 0 ? (
            <p className="mt-6 px-3 text-xs break-all text-muted-foreground">{list.docsDir}</p>
          ) : null}
        </div>
      </div>
    </DocsLayout>
  );
}

function DocRow(props: {
  doc: DocSummary;
  updatedAt: string;
  onOpen: () => void;
  onCopyPath: () => void;
  onDelete: () => void;
}) {
  const gt = useGT();
  return (
    <li className="group/doc-row relative flex items-center rounded-lg hover:bg-sidebar-row-hover">
      <button
        type="button"
        onClick={props.onOpen}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg py-2 ps-3 pe-10 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
      >
        <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-medium text-foreground">
          {props.doc.title}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">
          <RelativeMessageTime timestamp={props.updatedAt} />
        </span>
      </button>
      <div className="absolute end-1.5 flex items-center">
        <Menu>
          <MenuTrigger
            render={<Button size="icon-xs" variant="ghost-meta" aria-label={gt("Doc actions")} />}
          >
            <EllipsisIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem onClick={props.onOpen}>
              <T>Open</T>
            </MenuItem>
            <MenuItem onClick={props.onCopyPath}>
              <T>Copy path</T>
            </MenuItem>
            <MenuSeparator />
            <MenuItem variant="destructive" onClick={props.onDelete}>
              <T>Delete</T>
            </MenuItem>
          </MenuPopup>
        </Menu>
      </div>
    </li>
  );
}

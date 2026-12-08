import { Link, useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { EllipsisIcon } from "lucide-react";

import { docAbsolutePath, docSourceId, docsEnvironment, useDocSummary } from "~/state/docs";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";

import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
} from "../WorkspaceBreadcrumb";
import { DocEditor } from "./DocEditor";
import { DocsLayout } from "./DocsLayout";
import { DocsSourceIcon, docsSourceLabel } from "./DocsSourceIcon";
import { useDocActions } from "./useDocActions";

/** One doc as a full page, with the folders tree beside it. */
export function DocPage({ docId }: { docId: string }) {
  const gt = useGT();
  const navigate = useNavigate();
  const environmentId = usePrimaryEnvironmentId();
  const doc = useDocSummary(environmentId, docId) ?? null;
  const sources = useEnvironmentQuery(environmentId ? docsEnvironment.sources(environmentId) : null)
    .data?.sources;
  const source = sources?.find((entry) => entry.id === docSourceId(docId)) ?? null;
  const title = doc?.title ?? docId.replace(/\.md$/i, "").split("/").pop() ?? docId;
  const { deleteDoc, openWikiLink } = useDocActions(environmentId);
  const backToList = () => void navigate({ to: "/docs" });
  const openDoc = (id: string, replace = false) =>
    void navigate({ to: "/docs/$docId", params: { docId: id }, replace });

  return (
    <DocsLayout
      environmentId={environmentId}
      currentDocId={docId}
      areaLabel={title}
      header={
        <>
          <WorkspaceBreadcrumb ariaLabel={gt("Docs")}>
            <WorkspaceBreadcrumbItem>
              <Link to="/docs" className="hover:text-foreground">
                <T>Docs</T>
              </Link>
            </WorkspaceBreadcrumbItem>
            {source && source.kind !== "ghost" ? (
              <>
                <WorkspaceBreadcrumbSeparator />
                <WorkspaceBreadcrumbItem className="min-w-0 shrink gap-1.5">
                  {environmentId ? (
                    <DocsSourceIcon environmentId={environmentId} source={source} />
                  ) : null}
                  <span className="truncate">{docsSourceLabel(source)}</span>
                </WorkspaceBreadcrumbItem>
              </>
            ) : null}
            <WorkspaceBreadcrumbSeparator />
            <WorkspaceBreadcrumbItem current className="truncate">
              <h1 className="truncate">{title}</h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          <div className="ms-auto flex items-center">
            <Menu>
              <MenuTrigger
                render={<Button size="icon-sm" variant="ghost" aria-label={gt("Doc actions")} />}
              >
                <EllipsisIcon />
              </MenuTrigger>
              <MenuPopup align="end">
                <MenuItem
                  disabled={!source}
                  onClick={() =>
                    source && void navigator.clipboard?.writeText(docAbsolutePath(source, docId))
                  }
                >
                  <T>Copy path</T>
                </MenuItem>
                <MenuSeparator />
                <MenuItem
                  variant="destructive"
                  disabled={!doc}
                  onClick={() => {
                    if (!doc) return;
                    void deleteDoc(doc).then((deleted) => deleted && backToList());
                  }}
                >
                  <T>Delete</T>
                </MenuItem>
              </MenuPopup>
            </Menu>
          </div>
        </>
      }
    >
      <div data-doc-sheet="" className="min-h-0 flex-1 overflow-y-auto">
        {environmentId ? (
          <DocEditor
            key={docId}
            environmentId={environmentId}
            docId={docId}
            variant="page"
            onRenamed={(newId) => openDoc(newId, true)}
            onDeleted={backToList}
            onOpenWikiLink={(target) => void openWikiLink(docId, target, openDoc)}
          />
        ) : null}
      </div>
    </DocsLayout>
  );
}

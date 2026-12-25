import type { RunId } from "@t3tools/contracts";
import {
  repositoryFilePath,
  turnChanges,
  turnHasChanges,
} from "@t3tools/client-runtime/state/thread-repositories";
import { FileDiffIcon } from "lucide-react";
import { part, plural, T, useGT } from "gt-react";
import { memo, useState } from "react";
import type { TurnDiffSummary } from "../../types";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { DiffStatLabel } from "./DiffStatLabel";
import { PierreEntryIcon } from "./PierreEntryIcon";

const COLLAPSED_FILE_COUNT = 5;

/** The newest turn that changed files; the chat's end shows its changes. */
export function latestChangedTurn(
  summaries: ReadonlyArray<TurnDiffSummary>,
): TurnDiffSummary | null {
  let latest: TurnDiffSummary | null = null;
  for (const summary of summaries) {
    if (!turnHasChanges(summary)) continue;
    if (
      latest === null ||
      summary.checkpointTurnCount > latest.checkpointTurnCount ||
      (summary.checkpointTurnCount === latest.checkpointTurnCount &&
        summary.completedAt > latest.completedAt)
    ) {
      latest = summary;
    }
  }
  return latest;
}

interface ChangedFile {
  /** From the thread's folder, as the turn diff names it. */
  readonly path: string;
  /** Unset when the diff cannot be opened at this file. */
  readonly diffPath: string | undefined;
  readonly additions: number;
  readonly deletions: number;
}

function changedFiles(summary: TurnDiffSummary): ReadonlyArray<ChangedFile> {
  const changes = turnChanges(summary);
  return [
    ...changes.rootFiles.map((file) => ({ ...file, diffPath: file.path })),
    ...changes.repositories.flatMap((repository) =>
      repository.files.map((file) => {
        const diffPath =
          repository.relativePath === undefined
            ? undefined
            : repositoryFilePath(repository.relativePath, file.path);
        return {
          ...file,
          path: diffPath ?? `${repository.name}/${file.path}`,
          diffPath,
        };
      }),
    ),
  ];
}

export const ChatChangesCard = memo(function ChatChangesCard({
  summary,
  resolvedTheme,
  onOpenTurnDiff,
}: {
  summary: TurnDiffSummary;
  resolvedTheme: "light" | "dark";
  onOpenTurnDiff: (runId: RunId, filePath?: string) => void;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const { totals } = turnChanges(summary);
  const files = changedFiles(summary);
  const shownFiles = expanded ? files : files.slice(0, COLLAPSED_FILE_COUNT);
  const foldedCount = files.length - shownFiles.length;
  // A turn's file list can be a prefix of what it changed; the rest is only in the diff.
  const unlistedCount = Math.max(0, totals.count - files.length);
  const count = totals.count;
  const openFullDiff = () => onOpenTurnDiff(summary.runId);

  return (
    <section
      data-chat-changes-card=""
      aria-label={gt`Changed files`}
      className="overflow-hidden rounded-xl border border-border/60 bg-card"
    >
      <div className="flex items-center gap-2 py-1.5 ps-3 pe-1.5">
        <FileDiffIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate text-xs font-medium text-foreground">
          {gt`${plural({ count }, { one: part`${{ count }} file changed`, other: part`${{ count }} files changed` })}`}
        </span>
        <DiffStatLabel
          additions={totals.additions}
          deletions={totals.deletions}
          layout="inline"
          className="text-xs"
        />
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                size="xs"
                variant="ghost-meta"
                className="ms-auto"
                onClick={openFullDiff}
              />
            }
          >
            <T context="verb, opens the diff of changed files">Review</T>
          </TooltipTrigger>
          <TooltipPopup side="top">
            <T>Open the full diff</T>
          </TooltipPopup>
        </Tooltip>
      </div>
      <ul className="border-t border-separator p-1">
        {shownFiles.map((file) => (
          <li key={file.path}>
            <ChangedFileRow
              file={file}
              resolvedTheme={resolvedTheme}
              onOpen={() =>
                file.diffPath === undefined
                  ? openFullDiff()
                  : onOpenTurnDiff(summary.runId, file.diffPath)
              }
            />
          </li>
        ))}
      </ul>
      {foldedCount > 0 || expanded || unlistedCount > 0 ? (
        <div className="flex items-center gap-1 px-1 pb-1">
          {foldedCount > 0 ? (
            <Button type="button" size="xs" variant="ghost-meta" onClick={() => setExpanded(true)}>
              {gt`${plural({ count: foldedCount }, { one: part`Show ${{ count: foldedCount }} more`, other: part`Show ${{ count: foldedCount }} more` })}`}
            </Button>
          ) : expanded && files.length > COLLAPSED_FILE_COUNT ? (
            <Button type="button" size="xs" variant="ghost-meta" onClick={() => setExpanded(false)}>
              <T>Show less</T>
            </Button>
          ) : null}
          {unlistedCount > 0 && foldedCount === 0 ? (
            <Button type="button" size="xs" variant="ghost-meta" onClick={openFullDiff}>
              {gt`${plural({ count: unlistedCount }, { one: part`${{ count: unlistedCount }} more file in the full diff`, other: part`${{ count: unlistedCount }} more files in the full diff` })}`}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
});

function ChangedFileRow({
  file,
  resolvedTheme,
  onOpen,
}: {
  file: ChangedFile;
  resolvedTheme: "light" | "dark";
  onOpen: () => void;
}) {
  const slash = file.path.lastIndexOf("/");
  const directory = slash < 0 ? "" : file.path.slice(0, slash + 1);
  const name = file.path.slice(slash + 1);
  return (
    <button
      type="button"
      data-chat-changes-file={file.path}
      className="group flex h-7 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      onClick={onOpen}
    >
      <PierreEntryIcon
        pathValue={file.path}
        kind="file"
        theme={resolvedTheme}
        className="size-3.5"
      />
      <span className="flex min-w-0 flex-1 items-baseline font-mono text-xs">
        <span className="min-w-0 truncate text-muted-foreground">{directory}</span>
        <span className="max-w-[80%] shrink-0 truncate text-foreground/90 group-hover:text-foreground">
          {name}
        </span>
      </span>
      <DiffStatLabel
        additions={file.additions}
        deletions={file.deletions}
        className="shrink-0 text-2xs"
      />
    </button>
  );
}

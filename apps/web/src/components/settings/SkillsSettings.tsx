import {
  EDITORS,
  PROVIDER_DISPLAY_NAMES,
  type EnvironmentId,
  type ServerSkill,
  type ServerSkillSource,
} from "@t3tools/contracts";
import { ChevronRightIcon, FolderOpenIcon, SearchIcon, SquarePenIcon } from "lucide-react";
import { msg, T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { usePreferredEditor } from "../../editorPreferences";
import { useFileContextMenu } from "../../fileContextMenu";
import { cn, normalizeSearchText } from "../../lib/utils";
import type { EnvironmentPresentation } from "../../state/environments";
import { projectEnvironment } from "../../state/projects";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useSearchableSetting } from "./settingsSearch";
import { useSettingsScope } from "./SettingsScopeContext";
import {
  SettingsPageContainer,
  SettingsRow,
  SettingsSearchTarget,
  SettingsSection,
} from "./settingsLayout";

const SOURCE_ORDER: ReadonlyArray<ServerSkillSource> = [
  "personal",
  "project",
  "plugin",
  "system",
  "other",
];

const SOURCE_TITLES: Readonly<Record<ServerSkillSource, string>> = {
  personal: msg("Personal"),
  project: msg("Projects"),
  plugin: msg("Plugins"),
  system: msg("System"),
  other: msg("Other"),
};

const EDITOR_LABELS = new Map(EDITORS.map((editor) => [editor.id, editor.label]));

function skillFolder(path: string): string {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return cut > 0 ? path.slice(0, cut) : path;
}

function withHome(path: string, homePath: string | undefined): string {
  return homePath !== undefined && path.startsWith(homePath)
    ? `~${path.slice(homePath.length)}`
    : path;
}

function providerLabels(skill: ServerSkill): string[] {
  return [
    ...new Set(
      skill.providers.map(
        (provider) =>
          provider.displayName ?? PROVIDER_DISPLAY_NAMES[provider.driver] ?? provider.driver,
      ),
    ),
  ];
}

export function SkillsSettingsPanel() {
  const setting = useSearchableSetting();
  const { environment } = useSettingsScope();
  return (
    <SettingsPageContainer>
      {environment?.connection.phase === "connected" ? (
        <EnvironmentSkills key={environment.environmentId} environment={environment} />
      ) : (
        <SettingsSection {...setting("skills")}>
          <p className="px-3 py-2.5 text-sm text-muted-foreground">
            <T>Connect an environment to see its agents' skills.</T>
          </p>
        </SettingsSection>
      )}
    </SettingsPageContainer>
  );
}

function EnvironmentSkills({ environment }: { readonly environment: EnvironmentPresentation }) {
  const setting = useSearchableSetting();
  const gt = useGT();
  const resolve = useMessages();
  const environmentId = environment.environmentId;
  const query = useEnvironmentQuery(
    serverEnvironment.skills({ environmentId, input: {} }),
    resolve,
  );
  const [search, setSearch] = useState("");
  const skills = query.data?.skills ?? [];
  const homePath = query.data?.homePath;
  const needle = normalizeSearchText(search);
  const visible =
    needle === ""
      ? skills
      : skills.filter((skill) =>
          normalizeSearchText(
            [skill.name, skill.description ?? "", skill.path, ...providerLabels(skill)].join(" "),
          ).includes(needle),
        );

  return (
    <>
      <SettingsSearchTarget className="space-y-3 outline-none" {...setting("skills")}>
        <p className="px-3 text-xs text-muted-foreground">
          <T>
            Every skill your agents can load on this environment, and which agents see it. A skill
            linked into several agents' folders shows once.
          </T>
        </p>
        <InputGroup>
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            aria-label={gt("Search skills")}
            onChange={(event) => setSearch(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || search === "") return;
              event.preventDefault();
              event.stopPropagation();
              setSearch("");
            }}
            placeholder={gt("Search skills…")}
            role="searchbox"
            size="sm"
            type="text"
            value={search}
          />
        </InputGroup>
      </SettingsSearchTarget>
      {query.error !== null && skills.length === 0 ? (
        <p role="alert" className="px-3 text-sm text-destructive-foreground">
          {query.error}
        </p>
      ) : visible.length === 0 ? (
        <p className="px-3 text-sm text-muted-foreground">
          {query.isPending ? (
            <T>Loading skills…</T>
          ) : needle !== "" ? (
            <T>No skills match.</T>
          ) : (
            <T>No skills found. Agents list theirs once they are installed and signed in.</T>
          )}
        </p>
      ) : (
        SOURCE_ORDER.map((source) => {
          const group = visible.filter((skill) => skill.source === source);
          if (group.length === 0) return null;
          return (
            <SettingsSection key={source} title={resolve(SOURCE_TITLES[source])}>
              {group.map((skill) => (
                <SkillRow
                  key={skill.path}
                  environmentId={environmentId}
                  homePath={homePath}
                  skill={skill}
                />
              ))}
            </SettingsSection>
          );
        })
      )}
    </>
  );
}

function SkillRow({
  environmentId,
  homePath,
  skill,
}: {
  readonly environmentId: EnvironmentId;
  readonly homePath: string | undefined;
  readonly skill: ServerSkill;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const fileMenu = useFileContextMenu(environmentId);
  const [editor] = usePreferredEditor(
    fileMenu.capabilities.editorIds.filter((id) => id !== "file-manager"),
  );
  const folder = skillFolder(skill.path);

  return (
    <SettingsRow
      title={
        <button
          type="button"
          aria-expanded={open}
          className="inline-flex items-center gap-1 rounded-sm text-start outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onClick={() => setOpen((value) => !value)}
        >
          {skill.name}
          <ChevronRightIcon
            aria-hidden
            className={cn("size-3.5 shrink-0 text-muted-foreground", open && "rotate-90")}
          />
          {skill.enabled ? null : (
            <Badge size="sm" variant="secondary" className="ms-1">
              <T>Off</T>
            </Badge>
          )}
        </button>
      }
      description={
        skill.description === undefined ? undefined : (
          <span className={cn(!open && "line-clamp-2")}>{skill.description}</span>
        )
      }
      status={
        <span className="flex flex-wrap gap-x-2 gap-y-0.5">
          <span className="font-medium text-foreground/80">
            {providerLabels(skill).join(" · ")}
          </span>
          <span className="min-w-0 truncate">{withHome(folder, homePath)}</span>
        </span>
      }
      control={
        <>
          {editor === null ? null : (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    aria-label={gt("Open SKILL.md in {editor}", {
                      editor: EDITOR_LABELS.get(editor) ?? editor,
                    })}
                    size="icon-sm"
                    variant="ghost"
                    onClick={() =>
                      void fileMenu.activate(`editor:${editor}`, {
                        environmentId,
                        filePath: skill.path,
                        workspaceRoot: undefined,
                      })
                    }
                  />
                }
              >
                <SquarePenIcon />
              </TooltipTrigger>
              <TooltipPopup>
                {gt("Open SKILL.md in {editor}", { editor: EDITOR_LABELS.get(editor) ?? editor })}
              </TooltipPopup>
            </Tooltip>
          )}
          {fileMenu.capabilities.revealLabel === undefined ? null : (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    aria-label={fileMenu.capabilities.revealLabel}
                    size="icon-sm"
                    variant="ghost"
                    onClick={() =>
                      void fileMenu.activate("reveal-in-folder", {
                        environmentId,
                        filePath: folder,
                        workspaceRoot: undefined,
                        isDirectory: true,
                      })
                    }
                  />
                }
              >
                <FolderOpenIcon />
              </TooltipTrigger>
              <TooltipPopup>{fileMenu.capabilities.revealLabel}</TooltipPopup>
            </Tooltip>
          )}
        </>
      }
    >
      {open ? <SkillFile environmentId={environmentId} folder={folder} path={skill.path} /> : null}
    </SettingsRow>
  );
}

function SkillFile({
  environmentId,
  folder,
  path,
}: {
  readonly environmentId: EnvironmentId;
  readonly folder: string;
  readonly path: string;
}) {
  const resolve = useMessages();
  const query = useEnvironmentQuery(
    projectEnvironment.readFile({ environmentId, input: { cwd: folder, relativePath: path } }),
    resolve,
  );
  return (
    <div className="mt-2 mb-1.5 max-h-96 overflow-auto rounded-lg bg-foreground/[4%] px-3 py-2.5">
      {query.data ? (
        <pre className="font-mono text-xs leading-relaxed whitespace-pre-wrap text-foreground">
          {query.data.contents}
        </pre>
      ) : query.error !== null ? (
        <p role="alert" className="text-xs text-destructive-foreground">
          {query.error}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          <T>Loading…</T>
        </p>
      )}
    </div>
  );
}

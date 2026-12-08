import * as NodeOS from "node:os";

import type {
  ServerListSkillsResult,
  ServerProvider,
  ServerProviderSkill,
  ServerSkill,
  ServerSkillSource,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

type ListedSkill = {
  readonly skill: ServerProviderSkill;
  readonly provider: ServerProvider;
};

export function resolveServerSkillSource(
  skill: Pick<ServerProviderSkill, "path" | "scope">,
): ServerSkillSource {
  const path = skill.path.replaceAll("\\", "/");
  if (/\/\.(claude|codex|agents)\/plugins\//.test(path)) return "plugin";
  if (path.includes("/.codex/skills/.system/")) return "system";
  switch (skill.scope?.trim().toLowerCase()) {
    case "user":
    case "personal":
      return "personal";
    case "project":
    case "repo":
    case "repository":
    case "workspace":
    case "local":
      return "project";
    case "system":
      return "system";
    default:
      return "other";
  }
}

/** Every skill the providers list, once per resolved file, naming each provider that sees it. */
export function mergeServerSkills(
  listed: ReadonlyArray<ListedSkill & { readonly resolvedPath: string }>,
): ServerSkill[] {
  const byPath = new Map<string, ServerSkill>();
  for (const { skill, provider, resolvedPath } of listed) {
    const existing = byPath.get(resolvedPath);
    const entry = existing ?? {
      name: skill.name,
      ...(skill.description === undefined ? {} : { description: skill.description }),
      path: resolvedPath,
      source: resolveServerSkillSource(skill),
      enabled: skill.enabled,
      providers: [],
    };
    const providers = entry.providers.some((seen) => seen.instanceId === provider.instanceId)
      ? entry.providers
      : [
          ...entry.providers,
          {
            instanceId: provider.instanceId,
            driver: provider.driver,
            ...(provider.displayName === undefined ? {} : { displayName: provider.displayName }),
          },
        ];
    byPath.set(resolvedPath, {
      ...entry,
      ...(entry.description === undefined && skill.description !== undefined
        ? { description: skill.description }
        : {}),
      enabled: entry.enabled || skill.enabled,
      providers,
    });
  }
  return [...byPath.values()].toSorted((left, right) => left.name.localeCompare(right.name));
}

export const listServerSkills = Effect.fn("ServerSkills.list")(function* (
  providers: ReadonlyArray<ServerProvider>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const listed = providers
    .filter((provider) => provider.enabled && provider.installed)
    .flatMap((provider): ListedSkill[] => [
      ...provider.skills.map((skill) => ({ skill, provider })),
      ...(provider.workspaceSnapshots ?? []).flatMap((snapshot) =>
        snapshot.skills.map((skill) => ({ skill, provider })),
      ),
    ]);
  const resolved = yield* Effect.forEach(
    listed,
    (entry) =>
      fileSystem.realPath(entry.skill.path).pipe(
        Effect.orElseSucceed(() => entry.skill.path),
        Effect.map((resolvedPath) => ({ ...entry, resolvedPath })),
      ),
    { concurrency: 16 },
  );
  return {
    homePath: NodeOS.homedir(),
    skills: mergeServerSkills(resolved),
  } satisfies ServerListSkillsResult;
});

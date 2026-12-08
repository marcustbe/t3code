import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import { ProviderDriverKind, ProviderInstanceId, type ServerProvider } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { listServerSkills } from "./ServerSkills.ts";

const provider = (id: string, skills: ServerProvider["skills"]): ServerProvider => ({
  instanceId: ProviderInstanceId.make(id),
  driver: ProviderDriverKind.make(id),
  enabled: true,
  installed: true,
  version: "0.0.0",
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-12-03T00:00:00.000Z",
  models: [],
  slashCommands: [],
  skills,
});

describe("listServerSkills", () => {
  it.live("lists a skill linked into two agents' folders once, with both agents", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "t3-skills-" }));
      const real = `${root}/agents/skills/obs`;
      yield* fs.makeDirectory(real, { recursive: true });
      yield* fs.writeFileString(`${real}/SKILL.md`, "---\nname: obs\n---\n");
      yield* fs.makeDirectory(`${root}/claude/skills`, { recursive: true });
      yield* fs.symlink(real, `${root}/claude/skills/obs`);

      const result = yield* listServerSkills([
        provider("claudeAgent", [
          { name: "obs", path: `${root}/claude/skills/obs/SKILL.md`, scope: "user", enabled: true },
        ]),
        provider("codex", [
          {
            name: "obs",
            description: "Control OBS",
            path: `${real}/SKILL.md`,
            scope: "user",
            enabled: true,
          },
        ]),
        {
          ...provider("cursor", [{ name: "x", path: "/x/SKILL.md", enabled: true }]),
          installed: false,
        },
      ]);

      expect(result.skills).toEqual([
        {
          name: "obs",
          description: "Control OBS",
          path: `${real}/SKILL.md`,
          source: "personal",
          enabled: true,
          providers: [
            { instanceId: "claudeAgent", driver: "claudeAgent" },
            { instanceId: "codex", driver: "codex" },
          ],
        },
      ]);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live("tells project and plugin skills apart", () =>
    Effect.gen(function* () {
      const result = yield* listServerSkills([
        {
          ...provider("claudeAgent", [
            {
              name: "figma:use",
              path: "/home/me/.claude/plugins/cache/figma/skills/use/SKILL.md",
              scope: "user",
              enabled: true,
            },
          ]),
          workspaceSnapshots: [
            {
              cwd: "/work/app",
              checkedAt: "2026-12-03T00:00:00.000Z",
              slashCommands: [],
              skills: [
                {
                  name: "deploy",
                  path: "/work/app/.claude/skills/deploy/SKILL.md",
                  scope: "project",
                  enabled: true,
                },
              ],
            },
          ],
        },
      ]);

      expect(result.skills.map(({ name, source }) => ({ name, source }))).toEqual([
        { name: "deploy", source: "project" },
        { name: "figma:use", source: "plugin" },
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});

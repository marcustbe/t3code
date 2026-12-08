import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { HttpClient, HttpClientResponse } from "effect/http";

import {
  antigravityLanguageServerPort,
  antigravityQuotaToUsageLimits,
  readAntigravityQuotaSummary,
} from "./antigravityUsageLimits.ts";

const checkedAt = "2026-12-01T10:30:00.000Z";

// Shape returned by agy 1.5.20's RetrieveUserQuotaSummary for a Google AI Pro account.
const summary = {
  response: {
    groups: [
      {
        displayName: "Gemini Models",
        description:
          "Models within this group: Gemini 4 Neon, Gemini 4 Carbon, Orchestrator (Neon)",
        buckets: [
          {
            bucketId: "gemini-weekly",
            displayName: "Weekly Limit Remaining",
            window: "weekly",
            remainingFraction: 1,
            resetTime: "2026-12-08T10:26:32Z",
          },
          {
            bucketId: "gemini-5h",
            displayName: "Five Hour Limit Remaining",
            window: "5h",
            remainingFraction: 0.25,
            resetTime: "2026-12-01T15:26:32Z",
          },
        ],
      },
      {
        displayName: "Claude and GPT models",
        description: "Models within this group: Claude Opus 5.5, Claude Sonnet 5.5",
        buckets: [
          {
            bucketId: "3p-weekly",
            window: "weekly",
            remainingFraction: 0.5,
            resetTime: "2026-12-07T16:04:12Z",
          },
          // Proto3 JSON drops a zero fraction.
          { bucketId: "3p-5h", window: "5h", resetTime: "2026-12-01T12:00:00Z" },
        ],
      },
    ],
  },
};

const models = [
  { slug: "gemini-4-neon", name: "Gemini 4 Neon" },
  { slug: "gemini-4-carbon", name: "Gemini 4 Carbon" },
  { slug: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" },
  { slug: "claude-opus-5-5", name: "Claude Opus 5.5" },
  { slug: "claude-opus-5-5-alt", name: "Claude Opus 5.5 (claude-opus-5-5-alt)" },
  { slug: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" },
];

describe("antigravityQuotaToUsageLimits", () => {
  it("maps each group's 5-hour and weekly buckets to windows limited to its models", () => {
    const gemini = ["gemini-4-neon", "gemini-4-carbon", "gemini-pro-orchestrator-neon"];
    const thirdParty = ["claude-opus-5-5", "claude-opus-5-5-alt", "claude-sonnet-5-5"];
    expect(antigravityQuotaToUsageLimits({ summary, models, checkedAt })).toEqual({
      checkedAt,
      windows: [
        {
          id: "3p-5h",
          kind: "session",
          label: "Session · Claude and GPT",
          modelIds: thirdParty,
          usedPercent: 100,
          windowDurationMins: 300,
          resetsAt: "2026-12-01T12:00:00.000Z",
        },
        {
          id: "gemini-5h",
          kind: "session",
          label: "Session · Gemini",
          modelIds: gemini,
          usedPercent: 75,
          windowDurationMins: 300,
          resetsAt: "2026-12-01T15:26:32.000Z",
        },
        {
          id: "3p-weekly",
          kind: "weekly",
          label: "Weekly · Claude and GPT",
          modelIds: thirdParty,
          usedPercent: 50,
          windowDurationMins: 10080,
          resetsAt: "2026-12-07T16:04:12.000Z",
        },
        {
          id: "gemini-weekly",
          kind: "weekly",
          label: "Weekly · Gemini",
          modelIds: gemini,
          usedPercent: 0,
          windowDurationMins: 10080,
          resetsAt: "2026-12-08T10:26:32.000Z",
        },
      ],
    });
  });

  it("limits no model when a group's models cannot be matched", () => {
    const limits = antigravityQuotaToUsageLimits({ summary, models: [], checkedAt });
    expect(limits?.windows.map((window) => window.modelIds)).toEqual([[], [], [], []]);
  });

  it("skips disabled and unknown buckets and reports nothing without windows", () => {
    expect(
      antigravityQuotaToUsageLimits({
        summary: {
          response: {
            groups: [
              {
                displayName: "Gemini Models",
                buckets: [
                  { bucketId: "gemini-5h", window: "5h", remainingFraction: 1, disabled: true },
                  { bucketId: "gemini-daily", window: "daily", remainingFraction: 1 },
                ],
              },
            ],
          },
        },
        models,
        checkedAt,
      }),
    ).toBeUndefined();
    expect(antigravityQuotaToUsageLimits({ summary: {}, models, checkedAt })).toBeUndefined();
  });
});

describe("antigravityLanguageServerPort", () => {
  it("reads the HTTP port of the last start in the log", () => {
    const log = [
      "I1201 11:17:31.539094 83 server.go:1347] Language server listening on random port at 57670 for HTTPS (gRPC)",
      "I1201 11:17:31.539228 83 server.go:1355] Language server listening on random port at 57671 for HTTP",
      "I1201 11:20:00.000000 83 server.go:1355] Language server listening on random port at 60001 for HTTP",
    ].join("\n");
    expect(antigravityLanguageServerPort(log)).toBe(60001);
    expect(antigravityLanguageServerPort("no server here")).toBeUndefined();
  });
});

describe("readAntigravityQuotaSummary", () => {
  const portLine = (port: number) =>
    `I1201 server.go:1355] Language server listening on random port at ${port} for HTTP\n`;

  it.effect("asks a live agent's language server with T3's CSRF token, never a dead one", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const acpDirectory = yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-quota-" });
      const logDirectory = path.join(acpDirectory, "log");
      yield* fs.makeDirectory(logDirectory, { recursive: true });
      yield* fs.writeFileString(
        path.join(logDirectory, "acp-server-20261201_120000-222.log"),
        portLine(50002),
      );
      yield* fs.writeFileString(
        path.join(logDirectory, "acp-server-20261201_110000-111.log"),
        portLine(50001),
      );
      const requests: Array<{ url: string; csrf: string | undefined }> = [];
      const http = HttpClient.make((request) =>
        Effect.sync(() => {
          requests.push({ url: request.url, csrf: request.headers["x-codeium-csrf-token"] });
          return HttpClientResponse.fromWeb(request, Response.json(summary));
        }),
      );
      const result = yield* readAntigravityQuotaSummary({
        acpDirectory,
        csrfToken: "token-1",
        isAlive: (pid) => pid === 111,
      }).pipe(Effect.provideService(HttpClient.HttpClient, http));
      expect(result?.response?.groups).toHaveLength(2);
      expect(requests).toEqual([
        {
          url: "http://127.0.0.1:50001/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary",
          csrf: "token-1",
        },
      ]);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("succeeds empty when no agent is running or the server refuses", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const acpDirectory = yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-quota-" });
      const http = HttpClient.make((request) =>
        Effect.succeed(HttpClientResponse.fromWeb(request, new Response("", { status: 403 }))),
      );
      const read = readAntigravityQuotaSummary({
        acpDirectory,
        csrfToken: "token-1",
        isAlive: () => true,
      }).pipe(Effect.provideService(HttpClient.HttpClient, http));
      expect(yield* read).toBeUndefined();
      yield* fs.makeDirectory(path.join(acpDirectory, "log"));
      yield* fs.writeFileString(
        path.join(acpDirectory, "log", "acp-server-20261201_110000-111.log"),
        portLine(50001),
      );
      expect(yield* read).toBeUndefined();
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});

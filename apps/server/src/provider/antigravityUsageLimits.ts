import type {
  ServerProviderModel,
  ServerProviderUsageLimits,
  ServerProviderUsageWindow,
} from "@t3tools/contracts";
import { clampPercent, makeUsageLimits } from "@t3tools/provider-core/server/usageLimits";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

/**
 * agy serves the quota its `/usage` panel shows from the language server inside every `agy acp`
 * process. The server listens on a random localhost port that only its log names, and accepts
 * calls carrying the CSRF token T3 hands it through `ANTIGRAVITY_SERVER_CSRF_TOKEN`.
 */
export const ANTIGRAVITY_SERVER_CSRF_TOKEN_ENV = "ANTIGRAVITY_SERVER_CSRF_TOKEN";
const QUOTA_SUMMARY_PATH = "/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary";
const LOG_FILE = /^acp-server-(\d{8}_\d{6})-(\d+)\.log$/;
const HTTP_PORT_LINE = /Language server listening on random port at (\d+) for HTTP$/gm;
// Sessions, text generation and catalog probes each run their own process; any live one answers.
const MAX_CANDIDATE_LOGS = 4;
const MAX_LOG_BYTES = 256 * 1024;

const Bucket = Schema.Struct({
  bucketId: Schema.optionalKey(Schema.String),
  window: Schema.optionalKey(Schema.String),
  // Proto3 JSON leaves out zero, so an absent fraction means the bucket is spent.
  remainingFraction: Schema.optionalKey(Schema.Number),
  resetTime: Schema.optionalKey(Schema.String),
  disabled: Schema.optionalKey(Schema.Boolean),
});
const Group = Schema.Struct({
  displayName: Schema.optionalKey(Schema.String),
  description: Schema.optionalKey(Schema.String),
  buckets: Schema.optionalKey(Schema.Array(Bucket)),
});
export const AntigravityQuotaSummary = Schema.Struct({
  response: Schema.optionalKey(Schema.Struct({ groups: Schema.optionalKey(Schema.Array(Group)) })),
});
export type AntigravityQuotaSummary = typeof AntigravityQuotaSummary.Type;

const WINDOWS: Readonly<
  Record<
    string,
    { kind: ServerProviderUsageWindow["kind"]; label: string; windowDurationMins: number }
  >
> = {
  "5h": { kind: "session", label: "Session", windowDurationMins: 5 * 60 },
  weekly: { kind: "weekly", label: "Weekly", windowDurationMins: 7 * 24 * 60 },
};

const GROUP_MODELS_PREFIX = /^\s*Models within this group:\s*/i;

/** The group description is the only place the summary names its models: "Models within this group: A, B". */
function groupModelNames(description: string | undefined): ReadonlySet<string> {
  if (!description || !GROUP_MODELS_PREFIX.test(description)) return new Set();
  return new Set(
    description
      .replace(GROUP_MODELS_PREFIX, "")
      .split(",")
      .map((name) => name.trim().toLowerCase())
      .filter(Boolean),
  );
}

/** The picker suffixes a repeated name with its slug; the summary uses the plain name. */
function baseModelName(model: Pick<ServerProviderModel, "slug" | "name">): string {
  const suffix = ` (${model.slug})`;
  const name = model.name.endsWith(suffix) ? model.name.slice(0, -suffix.length) : model.name;
  return name.trim().toLowerCase();
}

function isoOrUndefined(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const parsed = DateTime.make(value);
  return Option.isSome(parsed) ? DateTime.formatIso(parsed.value) : undefined;
}

/**
 * One window per group and refresh window ("Session · Gemini"), limited to the group's models.
 * A group whose models cannot be matched limits no model rather than every model.
 */
export function antigravityQuotaToUsageLimits(input: {
  readonly summary: AntigravityQuotaSummary;
  readonly models: ReadonlyArray<Pick<ServerProviderModel, "slug" | "name">>;
  readonly checkedAt: string;
}): ServerProviderUsageLimits | undefined {
  const windows: ServerProviderUsageWindow[] = [];
  const seen = new Set<string>();
  for (const group of input.summary.response?.groups ?? []) {
    const groupName =
      group.displayName?.replace(/\s+models?$/i, "").trim() || group.displayName?.trim();
    const names = groupModelNames(group.description);
    const modelIds = input.models
      .filter((model) => names.has(baseModelName(model)))
      .map((model) => model.slug);
    for (const bucket of group.buckets ?? []) {
      const shape = bucket.window ? WINDOWS[bucket.window] : undefined;
      const id = bucket.bucketId?.trim();
      if (!shape || !id || bucket.disabled || seen.has(id)) continue;
      seen.add(id);
      const remaining = bucket.remainingFraction ?? 0;
      const resetsAt = isoOrUndefined(bucket.resetTime);
      windows.push({
        id,
        kind: shape.kind,
        label: groupName ? `${shape.label} · ${groupName}` : shape.label,
        modelIds,
        usedPercent: clampPercent((1 - remaining) * 100),
        windowDurationMins: shape.windowDurationMins,
        ...(resetsAt ? { resetsAt } : {}),
      });
    }
  }
  return windows.length > 0 ? makeUsageLimits({ checkedAt: input.checkedAt, windows }) : undefined;
}

/** A log can hold several starts; the last one names the live port. */
export function antigravityLanguageServerPort(log: string): number | undefined {
  const matches = [...log.matchAll(HTTP_PORT_LINE)];
  const port = Number(matches.at(-1)?.[1]);
  return Number.isInteger(port) && port > 0 && port < 65_536 ? port : undefined;
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

const decodeSummary = HttpClientResponse.schemaBodyJson(AntigravityQuotaSummary);

/**
 * Reads the quota summary from a running `agy acp` process of this profile. Never starts one:
 * the agent unpacks about 1 GB per launch. Succeeds with `undefined` when none answers.
 */
export const readAntigravityQuotaSummary = Effect.fn("readAntigravityQuotaSummary")(
  function* (input: {
    readonly acpDirectory: string;
    readonly csrfToken: string;
    readonly isAlive?: (pid: number) => boolean;
  }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const http = yield* HttpClient.HttpClient;
    const isAlive = input.isAlive ?? isProcessAlive;
    const logDirectory = path.join(input.acpDirectory, "log");
    const names = yield* fs
      .readDirectory(logDirectory)
      .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []));
    const candidates = names
      .flatMap((name) => {
        const match = LOG_FILE.exec(name);
        return match ? [{ name, startedAt: match[1]!, pid: Number(match[2]) }] : [];
      })
      .filter((log) => isAlive(log.pid))
      .toSorted((left, right) => right.startedAt.localeCompare(left.startedAt))
      .slice(0, MAX_CANDIDATE_LOGS);
    for (const candidate of candidates) {
      const logPath = path.join(logDirectory, candidate.name);
      const size = yield* fs.stat(logPath).pipe(
        Effect.map((info) => Number(info.size)),
        Effect.orElseSucceed(() => Number.POSITIVE_INFINITY),
      );
      if (size > MAX_LOG_BYTES) continue;
      const log = yield* fs.readFileString(logPath).pipe(Effect.orElseSucceed(() => ""));
      const port = antigravityLanguageServerPort(log);
      if (port === undefined) continue;
      const summary = yield* http
        .execute(
          HttpClientRequest.post(`http://127.0.0.1:${port}${QUOTA_SUMMARY_PATH}`).pipe(
            HttpClientRequest.setHeaders({
              "Connect-Protocol-Version": "1",
              "x-codeium-csrf-token": input.csrfToken,
            }),
            HttpClientRequest.bodyText("{}", "application/json"),
          ),
        )
        .pipe(
          Effect.flatMap(HttpClientResponse.filterStatusOk),
          Effect.flatMap(decodeSummary),
          Effect.timeout("5 seconds"),
          Effect.option,
        );
      if (Option.isSome(summary)) return summary.value;
    }
    return undefined;
  },
);

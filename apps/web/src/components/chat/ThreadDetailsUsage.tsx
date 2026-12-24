import {
  AuthProvidersManageScope,
  type EnvironmentId,
  type ProviderInstanceId,
  type ServerProvider,
  type ServerProviderUsageLimits,
  type ServerProviderUsageWindow,
  type UsageLimitSourceSnapshots,
} from "@t3tools/contracts";
import {
  type LimitPace,
  type LimitPoolWindow,
  paceOf,
  paceRemainingPercent,
  remainingPercent,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";
import { formatDuration, limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { msg, useGT, useMessages } from "gt-react";
import { CalendarIcon, ClockIcon, GaugeIcon, Minimize2Icon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { useClientSettings, usePrimarySettings } from "../../hooks/useSettings";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useEnvironmentScope } from "../../state/session";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { UsageAccessDialog } from "../usage/UsageAccessDialog";
import { formatContextWindowCompactionMessage } from "./compaction.logic";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LOCKED_ROW_CLASS,
  THREAD_DETAILS_PANEL_ROW_CLASS,
} from "./threadDetailsPanelStyles";
import {
  nextPoolReset,
  poolSources,
  resolveThreadDetailsLimits,
  resolveThreadHttpQuotas,
} from "./ThreadDetailsUsage.logic";

const PACE_LABEL: Record<LimitPace, string> = {
  ahead: msg("Ahead of pace"),
  on: msg("On pace"),
  under: msg("Under pace"),
};

export interface ThreadDetailsUsageInput {
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly model: string | null;
  readonly providers: readonly ServerProvider[];
  readonly sources: UsageLimitSourceSnapshots;
  readonly contextWindow: ContextWindowSnapshot | null;
}

export type UsageTone = "error" | "warning" | null;

function limitTone(left: number): UsageTone {
  if (left <= 10) return "error";
  if (left <= 20) return "warning";
  return null;
}

/** The selected provider's limit windows. Each row reads as room left and opens the usage page. */
export function ThreadDetailsUsage({
  environmentId,
  providerInstanceId,
  model,
  providers,
  sources,
}: Omit<ThreadDetailsUsageInput, "contextWindow"> & { readonly environmentId: EnvironmentId }) {
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const resolved = resolveThreadDetailsLimits(providerInstanceId, model, providers, sources, now);
  const quotas = resolveThreadHttpQuotas(providerInstanceId, sources);
  if (!resolved && quotas.length === 0) return null;

  return (
    <div className="flex flex-col">
      {resolved?.kind === "pool" ? (
        resolved.windows.map((window) => <PoolRow key={window.id} window={window} now={now} />)
      ) : resolved?.limits.needsUsageAccess && providerInstanceId !== null ? (
        <UsageAccessRow
          environmentId={environmentId}
          instanceId={providerInstanceId}
          providers={providers}
        />
      ) : (
        resolved &&
        (quotas.length === 0 || limitsNotice(resolved.limits) === null) && (
          <InstanceRows limits={resolved.limits} now={now} />
        )
      )}
      {quotas.map(({ key, accountLabel, window }) => (
        <LimitRow key={key} window={window} now={now} accountLabel={accountLabel} />
      ))}
    </div>
  );
}

function LimitIcon({ weekly }: { readonly weekly: boolean }) {
  const Icon = weekly ? CalendarIcon : ClockIcon;
  return <Icon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />;
}

function InstanceRows({
  limits,
  now,
}: {
  readonly limits: ServerProviderUsageLimits;
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const notice = limitsNotice(limits, m);
  if (notice) {
    return (
      <LimitLinkRow
        weekly={false}
        label={gt({ context: "usage limits row label" })`Limits`}
        ariaValue={gt`Unavailable`}
        title={notice}
        details={[]}
      >
        <span className="text-muted-foreground">{gt`Unavailable`}</span>
      </LimitLinkRow>
    );
  }
  return limits.windows.map((window) => <LimitRow key={window.id} window={window} now={now} />);
}

/** Limits that need T3 to read the agent's sign-in, which the user has not allowed yet. */
function UsageAccessRow({
  environmentId,
  instanceId,
  providers,
}: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly providers: readonly ServerProvider[];
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const canAnswer = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const provider = providers.find((entry) => entry.instanceId === instanceId);
  if (provider === undefined) return null;
  return (
    <>
      <div className={cn(THREAD_DETAILS_PANEL_LOCKED_ROW_CLASS, "flex items-center")}>
        <LimitIcon weekly={false} />
        <span className="min-w-0 truncate">
          {gt({ context: "usage limits row label" })`Limits`}
        </span>
        <span className="ms-auto shrink-0">
          {canAnswer ? (
            <Button size="micro" variant="outline" onClick={() => setOpen(true)}>
              {gt({ context: "allow reading an agent's usage limits" })`Set up`}
            </Button>
          ) : (
            <span className="text-muted-foreground">{gt`Unavailable`}</span>
          )}
        </span>
      </div>
      {open ? (
        <UsageAccessDialog
          prompts={[
            {
              environmentId,
              environmentLabel: "",
              instanceId,
              driver: provider.driver,
            },
          ]}
          onOpenChange={setOpen}
        />
      ) : null}
    </>
  );
}

/** The thread's context window: a small bar that fills as context is used, and Compact. */
export function ThreadDetailsContext({
  usage,
  onCompact,
  compactDisabledReason,
}: {
  readonly usage: ContextWindowSnapshot;
  readonly onCompact: (() => void) | undefined;
  /** Why compacting cannot start now; the button stays hoverable to say so. */
  readonly compactDisabledReason: string | null;
}) {
  const maxTokens = usage.maxTokens != null && usage.maxTokens > 0 ? usage.maxTokens : null;
  const used =
    maxTokens !== null && usage.usedPercentage !== null
      ? Math.round(Math.max(0, Math.min(100, usage.usedPercentage)))
      : null;
  const threshold = usage.autoCompactThreshold ?? null;
  const { inputTokens = null, cachedInputTokens = null, outputTokens = null } = usage;
  const gt = useGT();
  const m = useMessages();
  const locale = useFormattingLocale();
  const usedTokens = formatContextWindowTokens(usage.usedTokens, locale);
  const label = gt({ context: "context window row label" })`Context`;
  const ariaValue = used !== null ? gt`${{ used }}% used` : gt`${{ usedTokens }} tokens used`;
  return (
    <div className="flex items-center gap-1">
      <Tooltip>
        <TooltipTrigger
          render={
            <div
              tabIndex={0}
              aria-label={gt`${{ label }}: ${{ value: ariaValue }}`}
              className={cn(
                THREAD_DETAILS_PANEL_LOCKED_ROW_CLASS,
                "flex flex-1 cursor-default items-center outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              )}
            />
          }
        >
          <GaugeIcon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
          <span className="shrink-0">{label}</span>
          {used !== null ? (
            <span className="h-1 min-w-6 flex-1 overflow-hidden rounded-full bg-black/10 dark:bg-white/10 forced-colors:outline">
              <span
                className={cn(
                  "block h-full rounded-full forced-colors:bg-[Highlight]",
                  used >= 90 ? "bg-error" : used >= 80 ? "bg-warning" : "bg-foreground/80",
                )}
                style={{ width: used > 0 ? `max(${used}%, 4px)` : 0 }}
              />
            </span>
          ) : null}
          <span
            className={cn(
              "ms-auto shrink-0 tabular-nums",
              used !== null && used >= 90
                ? "text-error-foreground"
                : used !== null && used >= 80
                  ? "text-warning-foreground"
                  : "text-muted-foreground",
            )}
          >
            {used !== null ? `${used}%` : usedTokens}
          </span>
        </TooltipTrigger>
        <TooltipPopup side="left" sideOffset={16}>
          <div className="flex flex-col gap-0.5 text-muted-foreground">
            <span className="text-foreground">
              {used !== null
                ? gt`Context: ${{ used }}% used`
                : gt`Context: ${{ usedTokens }} tokens used`}
            </span>
            {maxTokens !== null ? (
              <span>
                {gt`${{ used: usage.usedTokens.toLocaleString(locale) }} of ${{ max: maxTokens.toLocaleString(locale) }} tokens`}
              </span>
            ) : null}
            {inputTokens !== null ? (
              <span>
                {cachedInputTokens !== null && cachedInputTokens > 0
                  ? gt`Input: ${{ tokens: inputTokens.toLocaleString(locale) }}, ${{ cached: cachedInputTokens.toLocaleString(locale) }} cached`
                  : gt`Input: ${{ tokens: inputTokens.toLocaleString(locale) }}`}
              </span>
            ) : null}
            {outputTokens !== null ? (
              <span>{gt`Output: ${{ tokens: outputTokens.toLocaleString(locale) }}`}</span>
            ) : null}
            {threshold !== null && threshold > 0 ? (
              <span>{formatContextWindowCompactionMessage(threshold, m, locale)}</span>
            ) : null}
          </div>
        </TooltipPopup>
      </Tooltip>
      {onCompact ? (
        <SharedTooltipTrigger
          render={
            <ThreadDetailsControl
              part="icon"
              tone="primary"
              className="me-1.5"
              aria-label={gt`Compact context`}
              aria-disabled={compactDisabledReason !== null ? true : undefined}
              onClick={compactDisabledReason !== null ? undefined : onCompact}
            >
              <Minimize2Icon className="size-3.5" aria-hidden />
            </ThreadDetailsControl>
          }
          label={compactDisabledReason ?? gt`Compact context`}
        />
      ) : null}
    </div>
  );
}

function LimitRow({
  window,
  now,
  accountLabel,
}: {
  readonly window: ServerProviderUsageWindow;
  readonly now: number;
  readonly accountLabel?: string;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const left = remainingPercent(window);
  const displayed = usageLimitDisplayPercent(left, showUsed);
  const pace = paceOf(window, now);
  const timeLeft = paceRemainingPercent(window, now);
  const resetsAt = window.resetsAt ? Date.parse(window.resetsAt) : Number.NaN;
  return (
    <LimitLinkRow
      weekly={window.kind === "weekly"}
      label={window.label}
      ariaValue={showUsed ? gt`${{ used: displayed }}% used` : gt`${{ left }}% left`}
      title={
        showUsed
          ? gt`${{ label: window.label }}: ${{ used: displayed }}% used`
          : gt`${{ label: window.label }}: ${{ left }}% left`
      }
      details={[
        accountLabel || null,
        pace && timeLeft !== null
          ? `${m(PACE_LABEL[pace])} · ${gt`${{ timeLeft }}% of the window left`}`
          : null,
        window.resetsAt && resetsAt > now
          ? gt`Resets in ${{ duration: formatDuration(resetsAt - now, m) }} · ${{ time: formatUpcomingTimestamp(window.resetsAt, timestampFormat, now, undefined, m) }}`
          : null,
      ]}
    >
      <LimitValue displayed={displayed} left={left} showUsed={showUsed} />
    </LimitLinkRow>
  );
}

function PoolRow({ window, now }: { readonly window: LimitPoolWindow; readonly now: number }) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const left = window.remainingPercent;
  const displayed = usageLimitDisplayPercent(left, showUsed);
  const accounts = window.members.length;
  const from = poolSources(window);
  const sourceLabels = [...from.hubs, ...(from.signedIn ? [gt`Signed-in accounts`] : [])];
  const next = nextPoolReset(window, now);
  const resetsAt = next?.member.window.resetsAt;
  const reset =
    next && resetsAt
      ? {
          duration: formatDuration(next.at - now, m),
          time: formatUpcomingTimestamp(resetsAt, timestampFormat, now, undefined, m),
        }
      : null;
  return (
    <LimitLinkRow
      weekly={window.kind === "weekly"}
      label={window.label}
      ariaValue={showUsed ? gt`${{ used: displayed }}% used` : gt`${{ left }}% left`}
      title={
        showUsed
          ? accounts > 1
            ? gt`${{ label: window.label }}: ${{ used: displayed }}% used across ${{ accounts }} accounts`
            : gt`${{ label: window.label }}: ${{ used: displayed }}% used`
          : accounts > 1
            ? gt`${{ label: window.label }}: ${{ left }}% left across ${{ accounts }} accounts`
            : gt`${{ label: window.label }}: ${{ left }}% left`
      }
      details={[
        window.pace ? m(PACE_LABEL[window.pace]) : null,
        next && reset
          ? accounts > 1
            ? gt`+${{ percent: next.restoresPercent }}% in ${{ duration: reset.duration }} · ${{ time: reset.time }}`
            : gt`Resets in ${{ duration: reset.duration }} · ${{ time: reset.time }}`
          : null,
        sourceLabels.length > 0 ? gt`From ${{ sources: sourceLabels.join(", ") }}` : null,
      ]}
    >
      <LimitValue displayed={displayed} left={left} showUsed={showUsed} />
    </LimitLinkRow>
  );
}

function LimitValue(props: {
  readonly displayed: number;
  readonly left: number;
  readonly showUsed: boolean;
}) {
  const gt = useGT();
  const tone = limitTone(props.left);
  return (
    <>
      <span
        className={
          tone === "error"
            ? "text-error-foreground"
            : tone === "warning"
              ? "text-warning-foreground"
              : "text-foreground"
        }
      >
        {props.displayed}%
      </span>{" "}
      <span className="text-muted-foreground">
        {props.showUsed
          ? gt({ context: "share of a usage limit, after a percentage" })`used`
          : gt({ context: "share of a usage limit, after a percentage" })`left`}
      </span>
    </>
  );
}

/** One limit as an icon, its name and what is left. The tooltip has the reset; a click opens Usage. */
function LimitLinkRow(props: {
  readonly weekly: boolean;
  readonly label: string;
  readonly ariaValue: string;
  readonly title: string;
  readonly details: ReadonlyArray<string | null>;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const descriptionId = useId();
  const details = props.details.filter((detail) => detail !== null);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Link
            to="/usage"
            aria-label={gt`${{ label: props.label }}: ${{ value: props.ariaValue }}`}
            aria-describedby={details.length > 0 ? descriptionId : undefined}
            className={cn(
              THREAD_DETAILS_PANEL_ROW_CLASS,
              "flex items-center border outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            )}
          />
        }
      >
        <LimitIcon weekly={props.weekly} />
        <span className="min-w-0 truncate">{props.label}</span>
        <span className="ms-auto shrink-0 whitespace-nowrap tabular-nums">{props.children}</span>
        {details.length > 0 ? (
          <span id={descriptionId} hidden>
            {details.join(". ")}
          </span>
        ) : null}
      </TooltipTrigger>
      {/* Rows sit 8px inside the card; clear its edge instead of overlapping it. */}
      <TooltipPopup side="left" sideOffset={16}>
        <div className="flex flex-col gap-0.5 text-muted-foreground">
          <span className="text-foreground">{props.title}</span>
          {details.map((detail) => (
            <span key={detail}>{detail}</span>
          ))}
          <span>{gt`Open usage`}</span>
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}

/** One label, hairline, and value row; the whole row opens the details tooltip. */
export function UsageRow({
  label,
  fill,
  tone,
  value,
  ariaValue = value,
  tooltip,
  muted = false,
}: {
  readonly label: string;
  /** Bar fill from 0 to 100. Null hides the bar. */
  readonly fill: number | null;
  readonly tone: UsageTone;
  readonly value: string;
  readonly ariaValue?: string;
  readonly tooltip: ReactNode;
  readonly muted?: boolean;
}) {
  const gt = useGT();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div
            tabIndex={0}
            aria-label={gt`${{ label }}: ${{ value: ariaValue }}`}
            className="col-span-3 grid h-6 cursor-default grid-cols-subgrid items-center rounded-lg px-2.5 outline-none hover:bg-black/[0.035] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:bg-black/[0.035] dark:hover:bg-white/[0.08] dark:data-popup-open:bg-white/[0.08]"
          />
        }
      >
        <span className="max-w-28 truncate text-muted-foreground">{label}</span>
        {fill !== null ? (
          <span className="relative h-[3px] rounded-full bg-muted-foreground/30 dark:bg-muted-foreground/20 forced-colors:outline">
            {fill > 0 ? (
              <span
                className={cn(
                  "absolute inset-y-0 left-0 rounded-full",
                  "forced-colors:bg-[Highlight]",
                  tone === "error"
                    ? "bg-error"
                    : tone === "warning"
                      ? "bg-warning"
                      : muted
                        ? "bg-muted-foreground"
                        : "bg-foreground/80",
                )}
                style={{ width: `max(${fill}%, 6px)` }}
              />
            ) : null}
          </span>
        ) : null}
        <span
          className={cn(
            // Text-only rows span the bar column so they never widen the shared value column.
            "text-end font-medium whitespace-nowrap tabular-nums",
            fill === null && "col-span-2",
            tone === "error"
              ? "text-error-foreground"
              : tone === "warning"
                ? "text-warning-foreground"
                : fill === null
                  ? "text-muted-foreground"
                  : "text-foreground/80",
          )}
        >
          {value}
        </span>
      </TooltipTrigger>
      {/* Rows sit 8px inside the card; clear its edge instead of overlapping it. */}
      <TooltipPopup side="left" sideOffset={16}>
        <div className="flex flex-col gap-0.5">{tooltip}</div>
      </TooltipPopup>
    </Tooltip>
  );
}

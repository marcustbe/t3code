import { toServerClock } from "@t3tools/client-runtime/clock";
import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/state/shell";
import { formatSubagentDisplayTitle } from "@t3tools/client-runtime/state/subagent-display";
import {
  isActiveSubagentStatus,
  promptTitle,
  waitingOnSubagentsLabel,
} from "@t3tools/client-runtime/state/subagentRuntime";
import type { ThreadCheckpointSummary } from "@t3tools/client-runtime/state/thread-checkpoints";
import { turnChanges } from "@t3tools/client-runtime/state/thread-repositories";
import { isCompleteTurnItemRow } from "@t3tools/client-runtime/state/threads";
import { turnItemIsWorkspacePreparation } from "@t3tools/client-runtime/state/turn-item-presentation";
import { commandDisplayText } from "@t3tools/client-runtime/work-log/command-label";
import type { EnvironmentId, OrchestrationV2Subagent, RunId } from "@t3tools/contracts";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { part, plural, T, useGT, useMessages } from "gt-react";
import {
  ActivityIcon,
  ArrowDownIcon,
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  FileDiffIcon,
  ListTodoIcon,
  TerminalIcon,
} from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { observeResize } from "~/lib/observeResize";
import { tickTextContent } from "~/lib/tickTextContent";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import { projectedWorkEntry } from "~/session-logic";
import { InlineButton } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { AgentElapsed } from "./AgentElapsed";
import { DiffStatLabel } from "./DiffStatLabel";
import type { ThreadNowItem } from "./ThreadNow";
import { toSubagentElapsedInput } from "./threadSubagentsPanel.logic";
import { stepLabel } from "./turnDetailAnnouncement";
import "./ComposerActivityPill.css";

/** How long a step has to last before the pill names it instead of "Working". */
const STEP_DWELL_MS = 1500;
/** How long a finished turn's changes stay in the pill. */
const FINISHED_MS = 12_000;
const MAX_AGENT_ROWS = 4;
/** --pill-move in ComposerActivityPill.css, plus a frame or two. */
const CLOSE_MS = 300;

function ActivitySpinner() {
  return (
    <svg
      aria-hidden
      ref={observeVisibleAnimation}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      data-activity="ring"
      className="motion-safe:visible-animate-spin"
    >
      <circle cx="8" cy="8" r="6.25" opacity="0.16" />
      <path d="M8 1.75A6.25 6.25 0 0 1 14.25 8" />
    </svg>
  );
}

/** Sizes the frame to its natural content, open panel included; CSS animates it there. */
function sizeFrame(
  frame: HTMLElement | null,
  open = frame?.querySelector('[data-activity="panel"][data-open="true"]') != null,
) {
  const inner = frame?.querySelector<HTMLElement>('[data-activity="inner"]');
  if (!frame || !inner) return;
  const details = open ? frame.querySelector<HTMLElement>('[data-activity="details"]') : null;
  const height = inner.offsetHeight + (details?.offsetHeight ?? 0);
  frame.style.width = `${Math.max(inner.offsetWidth, details?.offsetWidth ?? 0)}px`;
  frame.style.height = `${height}px`;
  // The chat ends above an open question.
  frame
    .closest<HTMLElement>("[data-chat-composer-stack]")
    ?.style.setProperty("--activity-height", `${height}px`);
}

function sizeFrameTo(content: HTMLElement | null) {
  if (!content) return;
  const measure = () => sizeFrame(content.closest<HTMLElement>('[data-activity="frame"]'));
  measure();
  return observeResize(content, measure);
}

/** Whether to render something that closes: true until the closing motion has played. */
function useMountedWhileClosing(open: boolean): boolean {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- only a timer knows the closing motion has ended
  useEffect(() => {
    if (open || !mounted) return;
    const timer = window.setTimeout(() => setMounted(false), CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [open, mounted]);
  return open || mounted;
}

// Keyed by step, so a burst of short tools keeps reading "Working".
function SustainedStep({ step, fallback }: { step: string; fallback: string }) {
  const [ready, setReady] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- only a timer knows a step has lasted
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), STEP_DWELL_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return ready ? step : fallback;
}

function ActivityTime({ start, environmentId }: { start: number; environmentId: EnvironmentId }) {
  const m = useMessages();
  return (
    <span
      className="text-muted-foreground tabular-nums"
      ref={tickTextContent((now) => {
        const seconds = Math.max(0, Math.floor((toServerClock(environmentId, now) - start) / 1000));
        return seconds === 0 ? "0s" : formatDuration(seconds * 1000, m);
      }, true)}
    />
  );
}

export interface ComposerActivityPillProps {
  readonly environmentId: EnvironmentId;
  readonly runId: RunId | null;
  readonly working: boolean;
  readonly compacting: boolean;
  /** What the provider is doing before the run has any step of its own. */
  readonly startup: string | null;
  readonly startedAt: string | null;
  readonly items: ReadonlyArray<ThreadStructureVisibleTurnItem>;
  readonly subagents: ReadonlyArray<OrchestrationV2Subagent>;
  readonly checkpoints: ReadonlyArray<ThreadCheckpointSummary>;
  readonly workspaceRoot: string | undefined;
  /** Work that outlives the turn, or a Stop still going through. */
  readonly work: ThreadNowItem | null;
  /** Set while the agent waits for an answer: gets the element the composer renders the question in. */
  readonly onQuestionHost: ((host: HTMLElement | null) => void) | null;
  readonly onOpenSubagents: (() => void) | undefined;
  readonly onOpenChanges: ((runId: RunId) => void) | undefined;
  /** Set while the end of the chat is out of view. */
  readonly scroll: { readonly summary: string | null; readonly onClick: () => void } | null;
}

/**
 * The pill floating above the composer: what the agent is doing, for how long, and the way back
 * to the end of the chat. A click opens the current step, background work, changes and subagents.
 * An open question takes over the whole pill.
 * Key it by thread.
 */
export function ComposerActivityPill(props: ComposerActivityPillProps) {
  const { runId, working, compacting, work, scroll, onOpenChanges, onQuestionHost } = props;
  const asking = onQuestionHost !== null;
  const gt = useGT();
  const m = useMessages();
  const foreground = working || compacting;
  const busy = foreground || work !== null;
  const windowsHost = props.workspaceRoot?.includes("\\") ?? false;

  const runItems = runId === null ? [] : props.items.filter(({ item }) => item.runId === runId);
  const current = working ? runItems.findLast(({ item }) => item.status === "running") : undefined;
  const command =
    current?.item.type === "command_execution" &&
    !turnItemIsWorkspacePreparation(current.item) &&
    !compacting
      ? commandDisplayText(current.item.input)
      : null;
  const labelOf = (row: ThreadStructureVisibleTurnItem) =>
    isCompleteTurnItemRow(row) && !turnItemIsWorkspacePreparation(row.item)
      ? stepLabel(projectedWorkEntry(row, m), props.workspaceRoot, windowsHost)
      : null;
  const step = (() => {
    if (compacting) return gt`Compacting context`;
    if (!current) return working ? props.startup : null;
    // A task list updates in an instant, so its progress stays in the panel.
    if (command !== null || current.item.type === "subagent" || current.item.type === "todo_list") {
      return null;
    }
    if (current.item.type === "assistant_message") return gt`Writing`;
    return labelOf(current);
  })();
  const taskList = working
    ? runItems.findLast(
        ({ item }) =>
          item.type === "todo_list" && item.steps.some((entry) => entry.status !== "completed"),
      )
    : undefined;
  const tasksLabel = taskList ? labelOf(taskList) : null;
  const agents = props.subagents.filter(
    (agent) => isActiveSubagentStatus(agent.status) || (runId !== null && agent.runId === runId),
  );
  const runningAgents = agents.filter((agent) => isActiveSubagentStatus(agent.status)).length;
  const checkpoint = props.checkpoints.findLast(
    (entry) => entry.runId === runId && entry.status !== "stale",
  );
  const changes = checkpoint ? turnChanges(checkpoint).totals : null;
  const totals = changes !== null && changes.count > 0 ? changes : null;

  const [opened, setOpened] = useState(false);
  // Only a turn seen live is announced as finished; opening an old chat stays quiet.
  const [liveRunId, setLiveRunId] = useState<RunId | null>(null);
  if (foreground && runId !== null && liveRunId !== runId) setLiveRunId(runId);
  // At the end of the chat the changes card already says it.
  const finished =
    !busy && !asking && scroll !== null && totals !== null && runId !== null && liveRunId === runId;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the timer retires a finished turn
  useEffect(() => {
    if (foreground || opened || liveRunId === null) return;
    const timer = window.setTimeout(() => setLiveRunId(null), FINISHED_MS);
    return () => window.clearTimeout(timer);
  }, [foreground, opened, liveRunId]);

  const shown = busy || finished || asking;
  const visible = shown || scroll !== null;
  if ((!shown || asking) && opened) setOpened(false);
  const open = opened && shown && !asking;
  const panelMounted = useMountedWhileClosing(open) && shown && !asking;
  const [workOpened, setWorkOpened] = useState(false);
  if (workOpened && (!panelMounted || !work?.details)) setWorkOpened(false);
  const workMounted = useMountedWhileClosing(workOpened);

  const frameRef = useRef<HTMLDivElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closing resizes the frame while the panel's own size stays
  useLayoutEffect(() => sizeFrame(frameRef.current, open), [open]);
  const closeOnOutsidePress = useEffectEvent((event: PointerEvent) => {
    const target = event.target;
    if (!(target instanceof Element) || frameRef.current?.contains(target)) return;
    // Its own dialogs and tooltips render in portals.
    if (target.closest("[data-base-ui-portal]")) return;
    setOpened(false);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for presses outside the open panel
  useEffect(() => {
    const ownerDocument = frameRef.current?.ownerDocument;
    if (!open || !ownerDocument) return;
    ownerDocument.addEventListener("pointerdown", closeOnOutsidePress, true);
    return () => ownerDocument.removeEventListener("pointerdown", closeOnOutsidePress, true);
  }, [open]);

  const fallback =
    runningAgents > 0 && !current ? waitingOnSubagentsLabel(runningAgents, m) : gt`Working`;
  const count = totals?.count ?? 0;
  const filesLabel = gt`${plural({ count }, { one: part`${{ count }} file changed`, other: part`${{ count }} files changed` })}`;
  const label: ReactNode = finished ? (
    filesLabel
  ) : !foreground ? (
    work?.title
  ) : step !== null && !open ? (
    <SustainedStep key={`${runId}:${step}`} step={step} fallback={fallback} />
  ) : (
    fallback
  );
  const start = foreground && props.startedAt ? Date.parse(props.startedAt) : Number.NaN;
  const scrollTitle = [gt`Scroll to end`, scroll?.summary].filter(Boolean).join(" · ");
  const hasRows =
    command !== null ||
    step !== null ||
    tasksLabel !== null ||
    work !== null ||
    totals !== null ||
    agents.length > 0;

  return (
    <div
      data-activity="anchor"
      data-reserve-space={busy || undefined}
      data-asking={asking || undefined}
    >
      <div
        ref={frameRef}
        data-activity="frame"
        data-expanded={open || asking}
        inert={!visible}
        className={
          open || asking
            ? "popup-glass"
            : "surface-glass shadow-(--hairline-edge-shadow) hover:shadow-(--hairline-edge-shadow-strong)"
        }
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !open) return;
          event.stopPropagation();
          setOpened(false);
        }}
      >
        <div data-activity="panel" data-open={open} inert={!open}>
          {panelMounted ? (
            <div
              ref={sizeFrameTo}
              data-activity="details"
              style={{
                width:
                  work !== null
                    ? "min(420px,100cqi)"
                    : command !== null
                      ? "min(352px,100cqi)"
                      : "min(308px,100cqi)",
              }}
            >
              {tasksLabel !== null ? (
                <div data-activity="row">
                  <ListTodoIcon aria-hidden />
                  <span className="truncate">{tasksLabel}</span>
                </div>
              ) : null}
              {command !== null ? (
                <div data-activity="row">
                  <TerminalIcon aria-hidden />
                  <SharedTooltipTrigger
                    render={
                      <code dir="ltr" className="truncate">
                        {command}
                      </code>
                    }
                    label={
                      <code className="line-clamp-6 whitespace-pre-wrap wrap-anywhere">
                        {command}
                      </code>
                    }
                  />
                </div>
              ) : step !== null || !hasRows ? (
                <div data-activity="row">
                  <ActivityIcon aria-hidden />
                  <span className="truncate">{step ?? gt`Thinking`}</span>
                </div>
              ) : null}
              {totals !== null && runId !== null ? (
                <button
                  type="button"
                  data-activity="row"
                  disabled={onOpenChanges === undefined}
                  onClick={() => onOpenChanges?.(runId)}
                >
                  <FileDiffIcon aria-hidden />
                  <span className="truncate">{filesLabel}</span>
                  <span className="ms-auto shrink-0">
                    <DiffStatLabel
                      layout="inline"
                      additions={totals.additions}
                      deletions={totals.deletions}
                    />
                  </span>
                </button>
              ) : null}
              {agents
                .slice(0, agents.length > MAX_AGENT_ROWS ? MAX_AGENT_ROWS - 1 : MAX_AGENT_ROWS)
                .map((agent) => (
                  <button
                    key={agent.id}
                    type="button"
                    data-activity="row"
                    disabled={props.onOpenSubagents === undefined}
                    onClick={props.onOpenSubagents}
                  >
                    <BotIcon aria-hidden />
                    <span className="truncate">
                      {formatSubagentDisplayTitle(
                        agent.title?.trim() || promptTitle(agent.prompt.trim()) || gt`Subagent`,
                      )}
                    </span>
                    <span className="ms-auto shrink-0 text-muted-foreground">
                      <AgentElapsed agent={toSubagentElapsedInput(agent)} />
                    </span>
                    {isActiveSubagentStatus(agent.status) ? (
                      <Spinner size="xs" />
                    ) : agent.status === "completed" ? (
                      <CheckIcon aria-hidden />
                    ) : (
                      <CircleAlertIcon aria-hidden />
                    )}
                  </button>
                ))}
              {agents.length > MAX_AGENT_ROWS ? (
                <button
                  type="button"
                  data-activity="row"
                  className="text-muted-foreground"
                  disabled={props.onOpenSubagents === undefined}
                  onClick={props.onOpenSubagents}
                >
                  {gt`View all ${{ count: agents.length }} agents`}
                </button>
              ) : null}
              {/* Last, so what Details unfolds pushes nothing else around. */}
              {work !== null ? (
                <>
                  <div data-activity="row" className="flex-wrap gap-y-0.5! py-1.5">
                    {work.icon}
                    <span className="min-w-0 flex-1 truncate">{work.title}</span>
                    <span className="flex shrink-0 items-baseline gap-2.5 text-muted-foreground">
                      {work.elapsed}
                      {work.details ? (
                        <InlineButton
                          aria-expanded={workOpened}
                          onClick={() => setWorkOpened(!workOpened)}
                        >
                          <T>Details</T>
                        </InlineButton>
                      ) : null}
                      {work.actions}
                    </span>
                    {work.description ? (
                      <span className="w-full truncate ps-5.75 text-muted-foreground">
                        {work.description}
                      </span>
                    ) : null}
                  </div>
                  {work.details && workMounted ? (
                    <div data-activity="work-details" data-open={workOpened} inert={!workOpened}>
                      {work.details}
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}
        </div>
        <div ref={sizeFrameTo} data-activity="inner">
          {asking ? <div ref={onQuestionHost} data-activity="question" /> : null}
          <div data-activity="summary" data-paired={shown && scroll ? "" : undefined}>
            {shown && !asking ? (
              <button
                type="button"
                data-activity="main"
                aria-expanded={open}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => setOpened(!open)}
              >
                {finished ? <FileDiffIcon aria-hidden /> : <ActivitySpinner />}
                <span
                  key={finished ? "finished" : foreground ? "foreground" : "background"}
                  data-activity="label"
                  className="max-w-72 truncate"
                >
                  {label}
                </span>
                {finished && totals !== null ? (
                  <DiffStatLabel
                    layout="inline"
                    additions={totals.additions}
                    deletions={totals.deletions}
                  />
                ) : Number.isFinite(start) ? (
                  <ActivityTime start={start} environmentId={props.environmentId} />
                ) : null}
              </button>
            ) : (
              <button
                type="button"
                data-activity="main"
                data-scroll-to-end={scroll ? "true" : undefined}
                disabled={scroll === null}
                onPointerDown={(event) => event.preventDefault()}
                onClick={scroll?.onClick}
              >
                <ChevronDownIcon aria-hidden />
                <span className="truncate">{scrollTitle}</span>
              </button>
            )}
          </div>
        </div>
        {shown ? (
          <button
            type="button"
            data-activity="arrow"
            data-scroll-to-end={scroll ? "true" : undefined}
            aria-label={scrollTitle}
            aria-hidden={scroll === null}
            disabled={scroll === null}
            onPointerDown={(event) => event.preventDefault()}
            onClick={scroll?.onClick}
          >
            <ArrowDownIcon aria-hidden />
          </button>
        ) : null}
      </div>
    </div>
  );
}

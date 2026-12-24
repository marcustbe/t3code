import "~/index.css";
import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/state/shell";
import type { ThreadCheckpointSummary } from "@t3tools/client-runtime/state/thread-checkpoints";
import { EnvironmentId, RunId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { ComposerActivityPill, type ComposerActivityPillProps } from "./ComposerActivityPill";

const runId = RunId.make("run-1");

const command = {
  item: {
    id: "command-1",
    runId,
    type: "command_execution",
    status: "running",
    input: "pnpm test",
  },
} as unknown as ThreadStructureVisibleTurnItem;

const checkpoint = {
  runId,
  status: "ready",
  files: [{ path: "a.ts", kind: "modified", additions: 4, deletions: 1 }],
} as unknown as ThreadCheckpointSummary;

function Pill(props: Partial<ComposerActivityPillProps>) {
  return (
    <div className="relative mt-96" style={{ containerType: "inline-size" }}>
      <ComposerActivityPill
        environmentId={EnvironmentId.make("test")}
        runId={runId}
        working={false}
        compacting={false}
        startup={null}
        startedAt={null}
        items={[]}
        subagents={[]}
        checkpoints={[]}
        workspaceRoot="/work"
        work={null}
        onQuestionHost={null}
        onOpenSubagents={undefined}
        onOpenChanges={undefined}
        scroll={null}
        {...props}
      />
    </div>
  );
}

it("opens to the running command and closes on Escape and an outside press", async () => {
  await using _screen = await render(<Pill working items={[command]} />);
  const pill = page.getByRole("button", { name: /^Working/ });

  await pill.click();
  await expect.element(page.getByText("pnpm test")).toBeVisible();
  pill.element().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await expect.element(page.getByText("pnpm test")).not.toBeInTheDocument();

  await pill.click();
  await expect.element(page.getByText("pnpm test")).toBeVisible();
  document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  await expect.element(page.getByText("pnpm test")).not.toBeInTheDocument();
});

it("offers the way back to the end of the chat, working or not", async () => {
  const onClick = vi.fn();
  const scroll = { summary: null, onClick };
  await using screen = await render(<Pill working scroll={scroll} />);
  await page.getByRole("button", { name: "Scroll to end" }).click();
  expect(onClick).toHaveBeenCalledTimes(1);

  await screen.rerender(<Pill scroll={{ ...scroll, summary: "Approval waiting" }} />);
  await page.getByRole("button", { name: "Scroll to end · Approval waiting" }).click();
  expect(onClick).toHaveBeenCalledTimes(2);
});

it("gives the whole pill to a question and goes back to work after it", async () => {
  const onQuestionHost = vi.fn<(host: HTMLElement | null) => void>();
  await using screen = await render(<Pill working items={[command]} />);
  const working = page.getByRole("button", { name: /^Working/ });
  await working.click();
  await expect.element(page.getByText("pnpm test")).toBeVisible();

  await screen.rerender(<Pill onQuestionHost={onQuestionHost} />);
  await expect.element(working).not.toBeInTheDocument();
  await expect.element(page.getByText("pnpm test")).not.toBeInTheDocument();
  expect(onQuestionHost.mock.lastCall?.[0]).toBeInstanceOf(HTMLElement);

  await screen.rerender(<Pill working items={[command]} />);
  expect(onQuestionHost.mock.lastCall?.[0]).toBeNull();
  await expect.element(working).toBeVisible();
  // The panel that was open before the question stays closed.
  await expect.element(page.getByText("pnpm test")).not.toBeInTheDocument();
});

it("announces changed files only for a turn seen live, and only while scrolled up", async () => {
  const changed = page.getByText("1 file changed");
  const scroll = { summary: null, onClick: () => undefined };

  await using screen = await render(<Pill checkpoints={[checkpoint]} scroll={scroll} />);
  await expect.element(changed).not.toBeInTheDocument();

  await screen.rerender(<Pill working checkpoints={[checkpoint]} scroll={scroll} />);
  await screen.rerender(<Pill checkpoints={[checkpoint]} scroll={scroll} />);
  await expect.element(changed).toBeVisible();

  await screen.rerender(<Pill checkpoints={[checkpoint]} />);
  await expect.element(changed).not.toBeInTheDocument();
});

import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import stylesheet from "~/index.css?inline";
import { act, render, type Screen, stubGlobal } from "../../../test/render";
import { PreviewPanelShell } from "./PreviewPanelShell";

function Workspace(props: { open: boolean; present?: boolean; children?: ReactNode }) {
  return (
    <div>
      <div data-workspace-area="composer">
        <input aria-label="Message New thread" />
      </div>
      <button type="button" aria-label="Toggle right panel" data-right-panel-toggle />
      {(props.present ?? true) ? (
        <PreviewPanelShell mode="inline" open={props.open}>
          {props.children ?? <div role="region" aria-label="Open a surface" tabIndex={-1} />}
        </PreviewPanelShell>
      ) : null}
    </div>
  );
}

// Mirrors rightPanel.toggle from the composer: the panel opens and the shortcut focuses its content.
async function openPanelFromComposer(screen: Screen) {
  await userEvent.click(screen.getByRole("textbox", { name: "Message New thread" }));
  await screen.rerender(<Workspace open />);
  await act(() => screen.getByRole("region", { name: "Open a surface" }).element().focus());
}

describe("PreviewPanelShell focus", () => {
  it("returns focus to the composer when a panel opened from it collapses", async () => {
    await using screen = await render(<Workspace open={false} />);
    await openPanelFromComposer(screen);

    await screen.rerender(<Workspace open={false} />);

    await expect.element(screen.getByRole("textbox", { name: "Message New thread" })).toHaveFocus();
  });

  it("returns focus to the composer when a panel opened from it unmounts", async () => {
    await using screen = await render(<Workspace open={false} />);
    await openPanelFromComposer(screen);

    await screen.rerender(<Workspace open={false} present={false} />);

    await expect.element(screen.getByRole("textbox", { name: "Message New thread" })).toHaveFocus();
  });
});

describe("PreviewPanelShell resize", () => {
  it("resizes the clipped content without changing the width property on its descendants", async () => {
    const storageKey = "test:preview-panel-live-width";
    const styles = document.createElement("style");
    styles.textContent = stylesheet;
    document.head.append(styles);
    const panel = (open: boolean) => (
      <div style={{ width: 1000 }}>
        <PreviewPanelShell
          mode="inline"
          defaultWidth={400}
          widthStorageKey={storageKey}
          open={open}
        >
          <div role="region" aria-label="Panel content" />
        </PreviewPanelShell>
      </div>
    );
    try {
      using _width = stubGlobal("innerWidth", 1000);
      await using screen = await render(panel(true));
      const handle = screen.getByRole("separator").element();
      const host = handle.parentElement!;
      const content = screen.getByRole("region", { name: "Panel content" }).element();
      const inheritedWidth = () => getComputedStyle(content).getPropertyValue("--resizable-width");
      const before = inheritedWidth();
      const pointer = { bubbles: true, pointerId: 1, button: 0 };
      // Synthetic events have no active browser pointer to capture.
      using _capture = vi.spyOn(handle, "setPointerCapture").mockImplementation(() => {});
      await act(() => {
        handle.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, clientX: 500 }));
        handle.dispatchEvent(new PointerEvent("pointermove", { ...pointer, clientX: 460 }));
      });

      await vi.waitFor(() => {
        expect(host.getBoundingClientRect().width).toBe(440);
        expect(content.getBoundingClientRect().width).toBe(439);
      });
      expect(inheritedWidth()).toBe(before);

      await act(() => {
        handle.dispatchEvent(new PointerEvent("pointerup", { ...pointer, clientX: 460 }));
      });
      await screen.rerender(panel(false));
      expect(content.getBoundingClientRect().width).toBe(439);
    } finally {
      styles.remove();
      localStorage.removeItem(storageKey);
    }
  });
});

describe("PreviewPanelShell resize", () => {
  it("restores the saved width and holds the chat's layout until the drag is released", async () => {
    const storageKey = "t3code:test-panel-width";
    localStorage.setItem(storageKey, "220");
    await using screen = await render(
      <div style={{ display: "flex", width: 700, height: 400 }}>
        {/* Like ChatView's column: it clips its held content rather than growing to it. */}
        <div
          data-chat-column
          style={{
            display: "flex",
            flex: 1,
            flexDirection: "column",
            minWidth: 0,
            overflowX: "hidden",
          }}
        >
          <header data-chat-header data-testid="header" />
          <div data-testid="timeline" />
        </div>
        <PreviewPanelShell mode="inline" widthStorageKey={storageKey}>
          <div />
        </PreviewPanelShell>
      </div>,
    );
    const handle = screen.container.querySelector<HTMLElement>("[role='separator']")!;
    const panel = handle.parentElement!;
    const timeline = screen.getByTestId("timeline").element() as HTMLElement;
    const header = screen.getByTestId("header").element() as HTMLElement;
    expect(panel.getBoundingClientRect().width).toBe(220);

    const { left, top } = handle.getBoundingClientRect();
    const pointer = {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      button: 0,
      buttons: 1,
      pointerType: "mouse",
      clientY: top + 10,
    };
    const columnWidth = timeline.parentElement!.clientWidth;
    handle.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, clientX: left }));
    handle.dispatchEvent(new PointerEvent("pointermove", { ...pointer, clientX: left - 50 }));
    await vi.waitFor(() => expect(panel.getBoundingClientRect().width).toBe(270));
    expect(timeline.style.width).toBe(`${columnWidth}px`);
    expect(header.style.width).toBe("");

    handle.dispatchEvent(new PointerEvent("pointerup", { ...pointer, clientX: left - 50 }));
    expect(timeline.style.width).toBe("");
    expect(localStorage.getItem(storageKey)).toBe("270");
    localStorage.removeItem(storageKey);
    localStorage.removeItem(`${storageKey}:history`);
  });
});

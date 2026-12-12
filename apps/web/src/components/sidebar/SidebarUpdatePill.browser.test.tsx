import type { DesktopUpdateState } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render, stubGlobal } from "../../../test/render";
import { SidebarUpdatePill } from "./SidebarUpdatePill";
import type { UpdateEverythingRow } from "./updateEverything.logic";

const mocks = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    version: 0,
    isElectron: true,
    update: null as DesktopUpdateState | null,
    hasUpdates: false,
    rows: [] as ReadonlyArray<UpdateEverythingRow>,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    notify: () => {
      mocks.version += 1;
      for (const listener of listeners) listener();
    },
  };
});
vi.mock("../../state/desktopUpdate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/desktopUpdate")>()),
  useDesktopUpdateState: (await import("react")).useSyncExternalStore.bind(
    null,
    mocks.subscribe,
    () => mocks.update,
  ),
}));
vi.mock("../../env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../env")>()),
  get isElectron() {
    return mocks.isElectron;
  },
}));
vi.mock("./useUpdateEverything", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useUpdateEverything: () => {
      useSyncExternalStore(mocks.subscribe, () => mocks.version);
      return {
        hasUpdates: mocks.hasUpdates,
        summary: "Update everything",
        version: null,
        providerCount: 0,
        rows: mocks.rows,
        machines: [],
        restarts: [],
      };
    },
  };
});

function nightlyUpdate(releaseNotes: DesktopUpdateState["releaseNotes"]): DesktopUpdateState {
  return {
    enabled: true,
    status: "available",
    channel: "nightly",
    currentVersion: "0.0.50-nightly.1",
    hostArch: "arm64",
    appArch: "arm64",
    runningUnderArm64Translation: false,
    availableVersion: "0.0.50-nightly.2",
    downloadedVersion: null,
    releaseNotes,
    omittedReleaseCount: 0,
    downloadPercent: null,
    checkedAt: null,
    message: null,
    errorContext: null,
    canRetry: false,
  };
}

function setup(
  update: DesktopUpdateState | null,
  {
    isElectron = true,
    hasUpdates = false,
    rows = [],
  }: {
    isElectron?: boolean;
    hasUpdates?: boolean;
    rows?: ReadonlyArray<UpdateEverythingRow>;
  } = {},
) {
  mocks.isElectron = isElectron;
  mocks.update = update;
  mocks.hasUpdates = hasUpdates;
  mocks.rows = rows;
}

describe("SidebarUpdatePill update everything", () => {
  it("checks this app too when it has no update on offer", async () => {
    const upToDate: DesktopUpdateState = {
      ...nightlyUpdate([]),
      status: "up-to-date",
      availableVersion: null,
    };
    const checkForUpdate = vi.fn(async () => ({ checked: true, state: upToDate }));
    using _bridge = stubGlobal("desktopBridge", { checkForUpdate });
    setup(upToDate, { hasUpdates: true });
    await using screen = await render(<SidebarUpdatePill />);
    await userEvent.click(screen.getByRole("button", { name: "Update everything" }));

    await expect.element(page.getByTestId("update-everything-popover")).toBeVisible();
    expect(checkForUpdate).toHaveBeenCalledOnce();
  });

  it("pops a compact menu up from the button instead of a modal, and a second press closes it", async () => {
    setup(null, {
      hasUpdates: true,
      rows: [
        {
          environmentId: null,
          label: "This Mac",
          app: "this-app",
          skipped: null,
          providers: ["Claude"],
        },
      ],
    });
    // Room above and to the left, like the sidebar footer's right end at the window's bottom.
    await using screen = await render(
      <div style={{ paddingTop: 400, paddingLeft: 400, width: 440 }}>
        <SidebarUpdatePill />
      </div>,
    );
    const button = screen.getByRole("button", { name: "Update everything" });
    await userEvent.click(button);

    const menu = page.getByTestId("update-everything-popover");
    await expect.element(menu).toBeVisible();
    await expect.element(page.getByRole("alertdialog")).not.toBeInTheDocument();
    await expect.element(menu.getByText("Update 1 machine", { exact: true })).toBeVisible();
    await expect.element(page.getByRole("dialog", { name: "Update 1 machine" })).toBeVisible();
    await expect.element(menu.getByText("This app, restarts last · Claude")).toBeVisible();
    // A menu, not a shrunken dialog: no Cancel; pointer open focuses the popup (no focus ring on Update).
    await expect.element(menu.getByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    await expect.element(menu).toHaveFocus();
    // It opens above the button, right-aligned to it.
    const buttonRect = button.element().getBoundingClientRect();
    await expect
      .poll(() => {
        const menuRect = menu.element().getBoundingClientRect();
        // Right-aligned to the button, within the viewport's collision padding.
        return (
          menuRect.bottom <= buttonRect.top && Math.abs(menuRect.right - buttonRect.right) <= 6
        );
      })
      .toBe(true);

    await userEvent.click(button);
    await expect.element(menu).not.toBeInTheDocument();
  });

  it("avoids an empty 0-machine table and offers no Update when only skipped machines remain", async () => {
    setup(null, {
      hasUpdates: true,
      rows: [
        {
          environmentId: null,
          label: "Remote box",
          app: null,
          skipped: "not connected",
          providers: [],
        },
      ],
    });
    await using screen = await render(<SidebarUpdatePill />);
    await userEvent.click(screen.getByRole("button", { name: "Update everything" }));

    await expect.element(page.getByText("Nothing to update")).toBeVisible();
    await expect.element(page.getByText("1 skipped")).toBeVisible();
    await expect.element(page.getByText("Update 0 machines?")).not.toBeInTheDocument();
    await expect.element(page.getByRole("table")).not.toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: "Update", exact: true }))
      .not.toBeInTheDocument();
  });

  it("still surfaces the update button for remote or provider updates when desktop updates are disabled", async () => {
    const disabled: DesktopUpdateState = {
      ...nightlyUpdate([]),
      enabled: false,
      status: "disabled",
      availableVersion: null,
      message: "Automatic updates on Linux require the AppImage or the .deb package.",
    };
    const checkForUpdate = vi.fn(async () => ({ checked: false, state: disabled }));
    using _bridge = stubGlobal("desktopBridge", { checkForUpdate });
    setup(disabled, { isElectron: true, hasUpdates: true });
    await using screen = await render(<SidebarUpdatePill />);

    const button = screen.getByRole("button", { name: "Update everything" });
    await expect.element(button).toBeVisible();
    await userEvent.click(button);

    await expect.element(page.getByRole("button", { name: "Cancel" })).toBeVisible();
    expect(checkForUpdate).not.toHaveBeenCalled();
  });
});

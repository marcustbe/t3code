import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
} from "react";
import {
  ArchiveIcon,
  FlaskConicalIcon,
  BotIcon,
  createLucideIcon,
  CalendarClockIcon,
  FileDiffIcon,
  FolderTreeIcon,
  GitBranchIcon,
  GlobeIcon,
  PlugIcon,
  BookOpenTextIcon,
  InfoIcon,
  MessageSquareTextIcon,
  MessagesSquareIcon,
  PanelsTopLeftIcon,
  KeyboardIcon,
  KeyRoundIcon,
  MicIcon,
  PaletteIcon,
  SearchIcon,
  ServerIcon,
  Settings2Icon,
  ShieldCheckIcon,
  SmartphoneIcon,
  WrenchIcon,
  XIcon,
  UserRoundIcon,
} from "lucide-react";
import { resolveEventKeys } from "@t3tools/shared/keybindings";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";

import { Button } from "../ui/button";
import { PickerRowContent } from "../ui/picker-row-content";
import {
  SidebarContent,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarInput,
} from "../ui/sidebar";
import { scrollToSettingsTarget } from "./settingsLayout";
import { useSettingsSectionPrefetch } from "./useSettingsSectionPrefetch";
import {
  searchSettings,
  revealSettingsSearchTarget,
  settingsNavGroups,
  SETTINGS_NAV_LABELS,
  SETTINGS_SECTION_LABELS,
  type SettingsPath,
  type SettingsSearchItem,
} from "./settingsSearch";
import {
  useAvailableSettingsSearchItems,
  useHasMcpGatewayEnvironment,
  useHasSecretProvidersEnvironment,
} from "./useAvailableSettingsSearchItems";
import { handleSettingsSectionKeyDown } from "./settingsSectionNavigation";
import { cn } from "../../lib/utils";
import { useClientSettings } from "../../hooks/useSettings";
import { workspaceAreaProps } from "../../lib/workspaceFocus";

const SnapShotIcon = createLucideIcon("snap-shot", [
  [
    "path",
    {
      d: "M8 3H6a3 3 0 0 0-3 3v2M16 3h2a3 3 0 0 1 3 3v2M21 16v2a3 3 0 0 1-3 3h-2M8 21H6a3 3 0 0 1-3-3v-2",
      key: "capture-frame",
    },
  ],
  ["rect", { width: "10", height: "8", x: "7", y: "8", rx: "2", key: "window" }],
  ["circle", { cx: "12", cy: "12", r: "1.5", key: "lens" }],
]);

const T3ConnectSettingsAccountRow = lazy(() =>
  import("../clerk/T3ConnectSidebarSignIn").then((module) => ({
    default: module.T3ConnectSettingsAccountRow,
  })),
);

const SETTINGS_SECTION_ICONS: Readonly<
  Record<SettingsPath, ComponentType<{ className?: string }>>
> = {
  "/settings/general": Settings2Icon,
  "/settings/diagnostics": WrenchIcon,
  "/settings/voice": MicIcon,
  "/settings/appearance": PaletteIcon,
  "/settings/chat": MessageSquareTextIcon,
  "/settings/diffs": FileDiffIcon,
  "/settings/projects": PanelsTopLeftIcon,
  "/settings/keybindings": KeyboardIcon,
  "/settings/snap-shot": SnapShotIcon,
  "/settings/providers": BotIcon,
  "/settings/tools": PlugIcon,
  "/settings/threads": MessagesSquareIcon,
  "/settings/browser": GlobeIcon,
  "/settings/connectors": PlugIcon,
  "/settings/skills": BookOpenTextIcon,
  "/settings/devices": SmartphoneIcon,
  "/settings/scheduled-tasks": CalendarClockIcon,
  "/settings/source-control": GitBranchIcon,
  "/settings/worktrees": FolderTreeIcon,
  "/settings/connections": ServerIcon,
  "/settings/access": ShieldCheckIcon,
  "/settings/secrets": KeyRoundIcon,
  "/settings/maintenance": WrenchIcon,
  "/settings/labs": FlaskConicalIcon,
  "/settings/about": InfoIcon,
  "/settings/archived": ArchiveIcon,
};

// Each section's icon sits on a coloured tile, like macOS System Settings. The hue names a
// shade trio in index.css (`[data-tile-hue]`); the chosen icon style decides how it is drawn.
// "/settings/account" is the T3 Connect Account row (no page of its own), tiled like a section.
const SETTINGS_SECTION_TILES: Readonly<Record<SettingsPath | "/settings/account", string>> = {
  "/settings/account": "cyan",
  "/settings/general": "zinc",
  "/settings/diagnostics": "zinc",
  "/settings/voice": "rose",
  "/settings/appearance": "blue",
  "/settings/chat": "green",
  "/settings/diffs": "orange",
  "/settings/projects": "indigo",
  "/settings/keybindings": "zinc",
  "/settings/snap-shot": "pink",
  "/settings/providers": "violet",
  "/settings/tools": "indigo",
  "/settings/threads": "teal",
  "/settings/browser": "sky",
  "/settings/connectors": "green",
  "/settings/skills": "orange",
  "/settings/devices": "zinc",
  "/settings/scheduled-tasks": "red",
  "/settings/source-control": "orange-deep",
  "/settings/worktrees": "amber",
  "/settings/connections": "blue-deep",
  "/settings/access": "green-deep",
  "/settings/secrets": "yellow",
  "/settings/maintenance": "zinc",
  "/settings/labs": "purple",
  "/settings/about": "zinc-light",
  "/settings/archived": "stone",
};

// Detail pages without a nav entry highlight the page that links to them.
const SETTINGS_DETAIL_PAGE_PARENTS: Readonly<Record<string, SettingsPath>> = {
  "/settings/diagnostics": "/settings/maintenance",
  "/settings/open-source-licenses": "/settings/about",
};

function scrollResultIntoView(row: HTMLElement | null) {
  row?.scrollIntoView({ block: "nearest" });
}

function SettingsTile({
  hue,
  icon: Icon,
}: {
  hue: string;
  icon: ComponentType<{ className?: string }>;
}) {
  const style = useClientSettings((settings) => settings.settingsIconStyle);
  return (
    <span
      aria-hidden
      data-settings-tile={style}
      data-tile-hue={hue}
      className="flex size-icon-tile shrink-0 items-center justify-center rounded-md"
    >
      <Icon className={style === "glyph" ? "size-icon-lg" : "size-icon-sm"} />
    </span>
  );
}

function AccountTile() {
  return <SettingsTile hue={SETTINGS_SECTION_TILES["/settings/account"]} icon={UserRoundIcon} />;
}

function SettingsSectionIcon({ to }: { to: SettingsPath }) {
  return <SettingsTile hue={SETTINGS_SECTION_TILES[to]} icon={SETTINGS_SECTION_ICONS[to]} />;
}

export function SettingsSidebarNav({
  pathname,
  besideHeader = false,
}: {
  pathname: string;
  /** The column's top is a 2.5rem header's too: the search field sits centred in that band. */
  besideHeader?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const navArea = workspaceAreaProps("settings-nav", 0, gt`Settings sections`);
  const navigate = useNavigate();
  const preloadSection = useSettingsSectionPrefetch();
  const currentHash = useLocation({ select: (location) => location.hash });
  const activePath = SETTINGS_DETAIL_PAGE_PARENTS[pathname] ?? pathname;
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeResultIndex, setActiveResultIndex] = useState(0);
  const [scrollActiveResult, setScrollActiveResult] = useState(true);
  const searchableItems = useAvailableSettingsSearchItems();
  const navGroups = settingsNavGroups(
    useHasSecretProvidersEnvironment(),
    useHasMcpGatewayEnvironment(),
  );
  const results = searchSettings(query, searchableItems, m);
  const isSearching = query.trim().length > 0;
  const hasResults = results.length > 0;
  const maxResultIndex = Math.max(results.length - 1, 0);
  // Persist the clamp so a shrink-then-recover of results keeps the clamped highlight.
  if (activeResultIndex > maxResultIndex) {
    setScrollActiveResult(true);
    setActiveResultIndex(maxResultIndex);
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener for the find and slash search shortcuts
  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const eventKeys = resolveEventKeys(event);
      const isFindShortcut =
        eventKeys.has("f") && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey;
      // Shift is allowed only when the layout types "/" with it (German Shift+7); Shift on
      // the physical Slash key types "?" or "," instead.
      const isSlashShortcut =
        eventKeys.has("/") &&
        (event.key === "/" || !event.shiftKey) &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey;
      if (!isFindShortcut && !isSlashShortcut) return;

      const target = event.target;
      if (
        target instanceof HTMLElement &&
        ((isSlashShortcut &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.isContentEditable)) ||
          target.closest(
            '[role="dialog"]:not([data-app-modal]), [aria-modal="true"]:not([data-app-modal]), [data-slot$="popup"]:not([data-app-modal]), [data-context-menu="true"], [data-keybinding-capture]',
          ) !== null)
      ) {
        return;
      }

      event.preventDefault();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleSectionClick = (to: SettingsPath) => {
    void navigate({
      to,
      hash: "",
      replace: true,
      hashScrollIntoView: false,
    });
  };

  const clearSearch = () => {
    setQuery("");
    setScrollActiveResult(true);
    setActiveResultIndex(0);
  };
  const handleSearchResultClick = (item: SettingsSearchItem) => {
    const targetId = item.targetId ?? item.id;
    revealSettingsSearchTarget(targetId);
    if (pathname === item.to && currentHash.replace(/^#/, "") === targetId) {
      scrollToSettingsTarget(targetId);
      return;
    }
    void navigate({
      to: item.to,
      hash: targetId,
      replace: true,
      hashScrollIntoView: false,
      state: { settingsTargetHighlight: true },
    });
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape" && (query || event.repeat)) {
      event.preventDefault();
      event.stopPropagation();
      clearSearch();
      return;
    }
    if (results.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = (activeResultIndex + 1) % results.length;
      setScrollActiveResult(true);
      setActiveResultIndex(next);
      const result = results[next];
      if (result) preloadSection(result.to);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      const next = (activeResultIndex - 1 + results.length) % results.length;
      setScrollActiveResult(true);
      setActiveResultIndex(next);
      const result = results[next];
      if (result) preloadSection(result.to);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const result = results[activeResultIndex];
      if (result) handleSearchResultClick(result);
    }
  };

  // Escape while searching, even on the Clear button, clears the search instead of closing Settings.
  const handleNavKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (isSearching && event.target instanceof Node && event.currentTarget.contains(event.target)) {
      event.preventDefault();
      event.stopPropagation();
      clearSearch();
      searchInputRef.current?.focus();
    }
  };

  return (
    <nav
      {...navArea}
      role="navigation"
      onKeyDown={handleNavKeyDown}
      // Fills the app sidebar below its Back row (AppSidebarLayout).
      className="flex min-h-0 flex-1 flex-col text-sidebar-foreground"
    >
      <SidebarContent
        className="overflow-x-hidden"
        // The sections scroll under the glass search field and end one corner radius below its top
        // edge, so nothing shows outside its rounded top corners.
        glassHeader
        scrollUnderHeader="calc(2rem - var(--control-radius))"
        // The search field stays put while the sections scroll under it.
        fixedHeader={
          <div
            className={cn(
              "px-(--sidebar-side-inset) [contain:inline-size]",
              besideHeader ? "pt-1" : "pt-(--sidebar-content-inset)",
            )}
          >
            {/* A glass field (index.css): the sections blur under it; it keeps the row grey at rest and a faint stroke. */}
            <div
              data-settings-search-field=""
              className="flex h-8 items-center gap-2 rounded-(--control-radius) ring-1 ring-foreground/6 ring-inset focus-within:ring-foreground/15 px-(--sidebar-row-content-inset) py-1.5 text-sm font-medium text-sidebar-muted-foreground hover:text-sidebar-foreground"
            >
              <SearchIcon className="size-4 shrink-0 text-(--sidebar-icon-color)" />
              {/* Native search inputs clear on Escape even during IME composition. */}
              <SidebarInput
                ref={searchInputRef}
                nativeInput
                type="text"
                value={query}
                onChange={(event) => {
                  setQuery(event.currentTarget.value);
                  setScrollActiveResult(true);
                  setActiveResultIndex(0);
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder={gt`Search`}
                aria-label={gt`Search settings`}
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={isSearching && hasResults}
                aria-controls={isSearching && hasResults ? "settings-search-results" : undefined}
                aria-activedescendant={
                  isSearching && results[activeResultIndex]
                    ? `settings-search-result-${results[activeResultIndex].id}`
                    : undefined
                }
                className="min-w-0 flex-1"
              />
              {isSearching ? (
                <Button
                  type="button"
                  size="icon-micro"
                  variant="ghost-muted"
                  className="shrink-0"
                  aria-label={gt`Clear settings search`}
                  onClick={() => {
                    clearSearch();
                    searchInputRef.current?.focus();
                  }}
                >
                  <XIcon className="size-3" />
                </Button>
              ) : null}
            </div>
          </div>
        }
      >
        <SidebarGroup>
          {/* Clear of the search field, so a hovered row's grey never touches it. */}
          <div className="flex flex-col gap-2 pt-3">
            {isSearching && results.length === 0 ? (
              <p
                role="status"
                className="px-2 py-6 text-center text-xs text-sidebar-muted-foreground"
              >
                <T>No settings found</T>
              </p>
            ) : null}
            {isSearching ? (
              <SidebarMenu
                // Results never widen the column; it keeps the section names' width.
                className="[contain:inline-size]"
                id={hasResults ? "settings-search-results" : undefined}
                role={hasResults ? "listbox" : undefined}
                aria-label={hasResults ? gt`Settings search results` : undefined}
              >
                {results.map((item, index) => (
                  <SidebarMenuItem
                    key={item.id}
                    role="presentation"
                    ref={
                      scrollActiveResult && index === activeResultIndex
                        ? scrollResultIntoView
                        : undefined
                    }
                  >
                    <SidebarMenuButton
                      id={`settings-search-result-${item.id}`}
                      role="option"
                      aria-selected={index === activeResultIndex}
                      tabIndex={-1}
                      size="sm"
                      isActive={index === activeResultIndex}
                      className="h-auto min-h-10"
                      onMouseMove={() => {
                        setScrollActiveResult(false);
                        setActiveResultIndex(index);
                      }}
                      onPointerEnter={() => preloadSection(item.to)}
                      onClick={() => handleSearchResultClick(item)}
                    >
                      <PickerRowContent
                        icon={<SettingsSectionIcon to={item.to} />}
                        title={
                          <span className="truncate text-sm font-medium text-sidebar-foreground">
                            {m(item.title)}
                          </span>
                        }
                        description={
                          <span className="truncate text-2xs text-sidebar-muted-foreground/75">
                            {m(SETTINGS_SECTION_LABELS[item.to])}
                          </span>
                        }
                      />
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            ) : null}
            {/* Hidden, not removed, while searching: the column is as wide as its longest section name. */}
            <div
              aria-hidden={isSearching || undefined}
              inert={isSearching}
              className={cn("flex flex-col gap-4", isSearching && "invisible h-0 overflow-hidden")}
            >
              {/* The T3 Connect account leads the sections, like the Apple Account in System Settings. */}
              <div className="[contain:inline-size]">
                <Suspense fallback={null}>
                  <T3ConnectSettingsAccountRow tile={<AccountTile />} />
                </Suspense>
              </div>
              <div onKeyDown={handleSettingsSectionKeyDown} className="flex flex-col gap-4">
                {navGroups.map((group, index) => (
                  <div key={group.heading} className="flex flex-col gap-1">
                    <h3
                      id={`settings-nav-group-${index}`}
                      className={cn(
                        "px-2 text-xs font-medium text-sidebar-muted-foreground/80",
                        group.headingHidden && "sr-only",
                      )}
                    >
                      {m(group.heading)}
                    </h3>
                    {/* The heading stays outside the group it names so NVDA does not read the name twice. */}
                    <div role="group" aria-labelledby={`settings-nav-group-${index}`}>
                      <SidebarMenu>
                        {group.paths.map((to) => {
                          const isActive = activePath === to || activePath.startsWith(`${to}/`);
                          return (
                            <SidebarMenuItem key={to}>
                              <SidebarMenuButton
                                data-settings-section={to}
                                aria-current={isActive ? "page" : undefined}
                                isActive={isActive}
                                onPointerEnter={() => preloadSection(to)}
                                onFocus={() => preloadSection(to)}
                                onClick={() => handleSectionClick(to)}
                              >
                                <SettingsSectionIcon to={to} />
                                <span className="truncate">{m(SETTINGS_NAV_LABELS[to])}</span>
                              </SidebarMenuButton>
                            </SidebarMenuItem>
                          );
                        })}
                      </SidebarMenu>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </SidebarGroup>
      </SidebarContent>
    </nav>
  );
}

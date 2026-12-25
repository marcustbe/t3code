import type { CSSProperties } from "react";
import { msg, useGT, useMessages, type Msg } from "gt-react";
import {
  DEFAULT_UNIFIED_SETTINGS,
  type ClientSettings,
  type HtmlPreviewWidth,
  type EffortDisplay,
  type SettingsIconStyle,
  MAX_APPEARANCE_CONTRAST,
  MAX_BACKGROUND_GRAIN,
  MAX_CHAT_WIDTH,
  MIN_CHAT_WIDTH,
  MAX_EDGE_PADDING,
  MAX_GLASS_OPACITY,
  MAX_LETTER_SPACING,
  MAX_INTERFACE_FONT_WEIGHT,
  MAX_PANEL_ANIMATION_DURATION_MS,
  MAX_TOP_BAR_BLUR,
  MIN_PRIMARY_TEXT_STRENGTH,
  MAX_WINDOW_BLUR_RADIUS,
  MIN_APPEARANCE_CONTRAST,
  MIN_EDGE_PADDING,
  MIN_GLASS_OPACITY,
  MIN_LETTER_SPACING,
  MIN_INTERFACE_FONT_WEIGHT,
  MIN_PANEL_ANIMATION_DURATION_MS,
  MIN_WINDOW_BLUR_RADIUS,
  COMPOSER_PLACEHOLDER_MAX_LENGTH,
} from "@t3tools/contracts/settings";
import { DEFAULT_COMPOSER_PLACEHOLDER } from "../../composerPlaceholder";
import { isElectron } from "../../env";
import { DraftInput } from "../ui/draft-input";
import { isMacPlatform } from "../../lib/utils";
import { useTheme } from "../../hooks/useTheme";
import type { ThemePreferenceMode } from "../../themePalette";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import { type SettingsSearchItemId, useSearchableSetting } from "./settingsSearch";
import { PanelAnimationsPreview } from "./PanelAnimationsPreview";
import { TypographySection } from "./TypographySettings";
import { SettingsSliderRow } from "./SettingsSliderRow";
import { SurfaceColorPicker } from "./SurfaceColorPicker";
import { ThreadDetailsItemsRow } from "./ThreadDetailsItemsRow";

const FULL_WIDTH_LABEL = msg({ context: "chat width" })`Full`;

const HTML_PREVIEW_WIDTH_LABELS: Record<HtmlPreviewWidth, string | Msg> = {
  chat: msg({ context: "HTML preview width" })`Match chat`,
  wide: msg("Wide"),
  full: FULL_WIDTH_LABEL,
};

const EFFORT_DISPLAY_LABELS: Record<EffortDisplay, string | Msg> = {
  label: msg({ context: "show effort as a word" })`Word`,
  bars: msg({ context: "show effort as bars" })`Bars`,
};

const SETTINGS_ICON_STYLE_LABELS: Record<SettingsIconStyle, string | Msg> = {
  gradient: msg({ context: "settings icon style" })`Gradient`,
  flat: msg({ context: "settings icon style" })`Flat`,
  duotone: msg({ context: "settings icon style" })`Duotone`,
  tint: msg({ context: "settings icon style" })`Soft tint`,
  glyph: msg({ context: "settings icon style" })`Icon only`,
};
const SETTINGS_ICON_STYLES = Object.keys(SETTINGS_ICON_STYLE_LABELS) as SettingsIconStyle[];

type ColorPatch = Partial<
  Pick<
    ClientSettings,
    | "messageBubbleColor"
    | "messageBubbleColorDark"
    | "sidebarColor"
    | "sidebarColorDark"
    | "mainAreaColor"
    | "mainAreaColorDark"
    | "rightPanelColor"
    | "rightPanelColorDark"
  >
>;

function ColorSwatch({
  label,
  ariaLabel,
  value,
  fallback,
  onChange,
}: {
  label: string;
  ariaLabel: string;
  value: string;
  /** Shown while unset: the default palette's colour. */
  fallback: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-muted-foreground">{label}</span>
      <SurfaceColorPicker ariaLabel={ariaLabel} value={value || fallback} onChange={onChange} />
    </div>
  );
}

/** One colour in light and dark mode: swatches opening the in-app colour picker; empty keeps the default. */
function ColorPairRow({
  searchId,
  description,
  lightKey,
  darkKey,
  light,
  dark,
  fallback,
  onChange,
}: {
  searchId: SettingsSearchItemId;
  description: string;
  lightKey: keyof ColorPatch;
  darkKey: keyof ColorPatch;
  light: string;
  dark: string;
  fallback: { readonly light: string; readonly dark: string };
  onChange: (patch: ColorPatch) => void;
}) {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const setting = searchableSetting(searchId);
  return (
    <SettingsRow
      {...setting}
      description={description}
      resetAction={
        light !== "" || dark !== "" ? (
          <SettingResetButton
            ariaLabel={gt`Reset ${{ name: setting.title }} to default`}
            onClick={() => onChange({ [lightKey]: "", [darkKey]: "" })}
          />
        ) : null
      }
      control={
        <div className="flex w-full items-center justify-end gap-4 sm:w-52">
          <ColorSwatch
            label={gt`Light`}
            ariaLabel={gt`${{ name: setting.title }}, light mode`}
            value={light}
            fallback={fallback.light}
            onChange={(value) => onChange({ [lightKey]: value })}
          />
          <ColorSwatch
            label={gt`Dark`}
            ariaLabel={gt`${{ name: setting.title }}, dark mode`}
            value={dark}
            fallback={fallback.dark}
            onChange={(value) => onChange({ [darkKey]: value })}
          />
        </div>
      }
    />
  );
}

// The default palette (index.css) each surface shows while its colour is unset.
const SURFACE_DEFAULTS = {
  sidebar: { light: "#fafafa", dark: "#181818" },
  mainArea: { light: "#ffffff", dark: "#141414" },
  rightPanel: { light: "#ffffff", dark: "#141414" },
  message: { light: "#ebebed", dark: "#242424" },
} as const;

const APPEARANCE_MODE_LABELS: Record<ThemePreferenceMode, string> = {
  system: msg("System"),
  light: msg("Light"),
  dark: msg("Dark"),
};

// Only the macOS desktop app can show the desktop through the window.
const WINDOW_TRANSPARENCY_SUPPORTED =
  isElectron && typeof navigator !== "undefined" && isMacPlatform(navigator.platform);

export function AppearanceSettingsPanel() {
  const searchableSetting = useSearchableSetting();
  const { appearanceMode, setAppearanceMode } = useTheme();
  const gt = useGT();
  const m = useMessages();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const glassOpacityRatio =
    (settings.glassOpacity - MIN_GLASS_OPACITY) / (MAX_GLASS_OPACITY - MIN_GLASS_OPACITY);
  const glassOpacitySliderStyle = {
    "--settings-slider-progress": `${glassOpacityRatio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - glassOpacityRatio}rem`,
  } as CSSProperties;
  const appearanceContrastRatio =
    (settings.appearanceContrast - MIN_APPEARANCE_CONTRAST) /
    (MAX_APPEARANCE_CONTRAST - MIN_APPEARANCE_CONTRAST);
  const appearanceContrastSliderStyle = {
    "--settings-slider-progress": `${appearanceContrastRatio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - appearanceContrastRatio}rem`,
  } as CSSProperties;
  const panelAnimationDurationRatio =
    (settings.panelAnimationDurationMs - MIN_PANEL_ANIMATION_DURATION_MS) /
    (MAX_PANEL_ANIMATION_DURATION_MS - MIN_PANEL_ANIMATION_DURATION_MS);
  const panelAnimationDurationSliderStyle = {
    "--settings-slider-progress": `${panelAnimationDurationRatio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - panelAnimationDurationRatio}rem`,
  } as CSSProperties;

  return (
    <SettingsPageContainer>
      <SettingsSection id="appearance" title={gt`Colors`}>
        <SettingsRow
          {...searchableSetting("color-scheme")}
          description={gt`Follow the system, or always use light or dark.`}
          control={
            <div className="w-full sm:w-40">
              <Select
                value={appearanceMode}
                onValueChange={(value) => {
                  if (value === "system" || value === "light" || value === "dark")
                    setAppearanceMode(value);
                }}
              >
                <SelectTrigger size="sm" className="w-full min-w-0" aria-label={gt`Color scheme`}>
                  <SelectValue>{m(APPEARANCE_MODE_LABELS[appearanceMode])}</SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  {(["system", "light", "dark"] as const).map((mode) => (
                    <SelectItem key={mode} value={mode}>
                      {m(APPEARANCE_MODE_LABELS[mode])}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
          }
        />
        <ColorPairRow
          searchId="sidebar-color"
          description={gt`The left sidebar in light and dark mode.`}
          lightKey="sidebarColor"
          darkKey="sidebarColorDark"
          light={settings.sidebarColor}
          dark={settings.sidebarColorDark}
          fallback={SURFACE_DEFAULTS.sidebar}
          onChange={updateSettings}
        />
        <ColorPairRow
          searchId="main-area-color"
          description={gt`The chat and other pages in light and dark mode.`}
          lightKey="mainAreaColor"
          darkKey="mainAreaColorDark"
          light={settings.mainAreaColor}
          dark={settings.mainAreaColorDark}
          fallback={SURFACE_DEFAULTS.mainArea}
          onChange={updateSettings}
        />
        <ColorPairRow
          searchId="right-panel-color"
          description={gt`The right panel in light and dark mode.`}
          lightKey="rightPanelColor"
          darkKey="rightPanelColorDark"
          light={settings.rightPanelColor}
          dark={settings.rightPanelColorDark}
          fallback={SURFACE_DEFAULTS.rightPanel}
          onChange={updateSettings}
        />
        <ColorPairRow
          searchId="message-bubble-color"
          description={gt`Your messages in the chat, in light and dark mode.`}
          lightKey="messageBubbleColor"
          darkKey="messageBubbleColorDark"
          light={settings.messageBubbleColor}
          dark={settings.messageBubbleColorDark}
          fallback={SURFACE_DEFAULTS.message}
          onChange={updateSettings}
        />
        <SettingsSliderRow
          searchId="message-bubble-opacity"
          inputId="message-bubble-opacity-input"
          label={gt`Message opacity`}
          description={gt`How solid the background of your messages is.`}
          value={settings.messageBubbleOpacity}
          defaultValue={DEFAULT_UNIFIED_SETTINGS.messageBubbleOpacity}
          onChange={(messageBubbleOpacity) => updateSettings({ messageBubbleOpacity })}
          min={0}
          max={100}
        />
        <SettingsRow
          {...searchableSetting("setting-appearance-contrast")}
          description={gt`Adjust the contrast of colors and borders across the interface.`}
          resetAction={
            settings.appearanceContrast !== DEFAULT_UNIFIED_SETTINGS.appearanceContrast ? (
              <SettingResetButton
                ariaLabel={gt`Reset contrast to default`}
                onClick={() =>
                  updateSettings({
                    appearanceContrast: DEFAULT_UNIFIED_SETTINGS.appearanceContrast,
                  })
                }
              />
            ) : null
          }
          control={
            <div className="flex w-full items-center gap-3 sm:w-52">
              <output
                className="min-w-12 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs font-medium tabular-nums text-foreground"
                htmlFor="appearance-contrast"
              >
                {settings.appearanceContrast}%
              </output>
              <input
                aria-label={gt`Contrast`}
                className="settings-slider min-w-0 flex-1"
                id="appearance-contrast"
                max={MAX_APPEARANCE_CONTRAST}
                min={MIN_APPEARANCE_CONTRAST}
                onChange={(event) => {
                  const appearanceContrast = Number(event.currentTarget.value);
                  if (
                    Number.isInteger(appearanceContrast) &&
                    appearanceContrast >= MIN_APPEARANCE_CONTRAST &&
                    appearanceContrast <= MAX_APPEARANCE_CONTRAST
                  ) {
                    updateSettings({ appearanceContrast });
                  }
                }}
                step={1}
                style={appearanceContrastSliderStyle}
                type="range"
                value={settings.appearanceContrast}
              />
            </div>
          }
        />
      </SettingsSection>

      <SettingsSection id="appearance-window" title={gt`Window`}>
        <SettingsRow
          {...searchableSetting("setting-glass-opacity")}
          description={gt`Higher values make menus, dialogs, and the composer more solid.`}
          resetAction={
            settings.glassOpacity !== DEFAULT_UNIFIED_SETTINGS.glassOpacity ? (
              <SettingResetButton
                ariaLabel={gt`Reset glass opacity to default`}
                onClick={() =>
                  updateSettings({ glassOpacity: DEFAULT_UNIFIED_SETTINGS.glassOpacity })
                }
              />
            ) : null
          }
          control={
            <div className="flex w-full items-center gap-3 sm:w-52">
              <output
                className="min-w-12 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs font-medium tabular-nums text-foreground"
                htmlFor="glass-opacity"
              >
                {settings.glassOpacity}%
              </output>
              <input
                aria-label={gt`Glass opacity`}
                className="settings-slider min-w-0 flex-1"
                id="glass-opacity"
                max={MAX_GLASS_OPACITY}
                min={MIN_GLASS_OPACITY}
                onChange={(event) => {
                  const glassOpacity = Number(event.currentTarget.value);
                  if (
                    Number.isInteger(glassOpacity) &&
                    glassOpacity >= MIN_GLASS_OPACITY &&
                    glassOpacity <= MAX_GLASS_OPACITY
                  ) {
                    updateSettings({ glassOpacity });
                  }
                }}
                step={1}
                style={glassOpacitySliderStyle}
                type="range"
                value={settings.glassOpacity}
              />
            </div>
          }
        />
        {WINDOW_TRANSPARENCY_SUPPORTED ? (
          <>
            <SettingsRow
              {...searchableSetting("window-material")}
              description={gt`Ghost's adjustable see-through blur, or the sidebar macOS's own apps use (the rest of the window stays solid).`}
              resetAction={
                settings.windowMaterial !== DEFAULT_UNIFIED_SETTINGS.windowMaterial ? (
                  <SettingResetButton
                    ariaLabel={gt`Reset window background to default`}
                    onClick={() =>
                      updateSettings({ windowMaterial: DEFAULT_UNIFIED_SETTINGS.windowMaterial })
                    }
                  />
                ) : null
              }
              control={
                <div className="w-full sm:w-40">
                  <Select
                    value={settings.windowMaterial}
                    onValueChange={(value) => {
                      if (value === "ghost" || value === "apple")
                        updateSettings({ windowMaterial: value });
                    }}
                  >
                    <SelectTrigger
                      size="sm"
                      className="w-full min-w-0"
                      aria-label={gt`Window background`}
                    >
                      <SelectValue>
                        {settings.windowMaterial === "apple" ? gt`Apple sidebar` : gt`Ghost blur`}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectPopup align="end" alignItemWithTrigger={false}>
                      <SelectItem value="ghost">{gt`Ghost blur (default)`}</SelectItem>
                      <SelectItem value="apple">{gt`Apple sidebar`}</SelectItem>
                    </SelectPopup>
                  </Select>
                </div>
              }
            />
            {settings.windowMaterial === "apple" ? null : (
              <SettingsSliderRow
                searchId="sidebar-surface-opacity"
                inputId="sidebar-surface-opacity-input"
                label={gt`Sidebar opacity`}
                description={gt`Lower values let the desktop show through the left sidebar.`}
                value={settings.sidebarSurfaceOpacity}
                defaultValue={DEFAULT_UNIFIED_SETTINGS.sidebarSurfaceOpacity}
                onChange={(sidebarSurfaceOpacity) => updateSettings({ sidebarSurfaceOpacity })}
              />
            )}
            {settings.windowMaterial === "apple" ? null : (
              <SettingsSliderRow
                searchId="content-surface-opacity"
                inputId="content-surface-opacity-input"
                label={gt`Main area opacity`}
                description={gt`Lower values let the desktop show through the chat and other pages.`}
                value={settings.contentSurfaceOpacity}
                defaultValue={DEFAULT_UNIFIED_SETTINGS.contentSurfaceOpacity}
                onChange={(contentSurfaceOpacity) => updateSettings({ contentSurfaceOpacity })}
              />
            )}
            {settings.windowMaterial === "apple" ? null : (
              <>
                <SettingsSliderRow
                  searchId="panel-surface-opacity"
                  inputId="panel-surface-opacity-input"
                  label={gt`Right panel opacity`}
                  description={gt`Lower values let the desktop show through the right panel.`}
                  value={settings.panelSurfaceOpacity}
                  defaultValue={DEFAULT_UNIFIED_SETTINGS.panelSurfaceOpacity}
                  onChange={(panelSurfaceOpacity) => updateSettings({ panelSurfaceOpacity })}
                />
                <SettingsSliderRow
                  searchId="window-blur-radius"
                  inputId="window-blur-radius-input"
                  label={gt`Background blur`}
                  description={gt`How much the desktop behind see-through areas is blurred.`}
                  value={settings.windowBlurRadius}
                  defaultValue={DEFAULT_UNIFIED_SETTINGS.windowBlurRadius}
                  onChange={(windowBlurRadius) => updateSettings({ windowBlurRadius })}
                  min={MIN_WINDOW_BLUR_RADIUS}
                  max={MAX_WINDOW_BLUR_RADIUS}
                  unit="pt"
                />
              </>
            )}
          </>
        ) : null}
        <SettingsSliderRow
          searchId="background-grain"
          inputId="background-grain-input"
          label={gt`Background grain`}
          description={gt`Noise texture over the sidebar, main area and panels.`}
          value={settings.backgroundGrain}
          defaultValue={DEFAULT_UNIFIED_SETTINGS.backgroundGrain}
          onChange={(backgroundGrain) => updateSettings({ backgroundGrain })}
          min={0}
          max={MAX_BACKGROUND_GRAIN}
        />
      </SettingsSection>

      <SettingsSection id="appearance-text" title={gt`Text`}>
        <SettingsSliderRow
          searchId="primary-text-strength"
          inputId="primary-text-strength-input"
          label={gt`Text strength`}
          description={gt`Opacity of primary text and icons.`}
          value={settings.primaryTextStrength}
          defaultValue={DEFAULT_UNIFIED_SETTINGS.primaryTextStrength}
          onChange={(primaryTextStrength) => updateSettings({ primaryTextStrength })}
          min={MIN_PRIMARY_TEXT_STRENGTH}
          max={100}
        />
        <SettingsSliderRow
          searchId="text-weight"
          inputId="text-weight-input"
          label={gt`Text weight`}
          description={gt`Thinner or bolder interface text. Chat text has its own weight.`}
          value={settings.fontWeightInterface}
          defaultValue={DEFAULT_UNIFIED_SETTINGS.fontWeightInterface}
          onChange={(fontWeightInterface) => updateSettings({ fontWeightInterface })}
          min={MIN_INTERFACE_FONT_WEIGHT}
          max={MAX_INTERFACE_FONT_WEIGHT}
          step={100}
          ticks
          format={String}
        />
        <SettingsSliderRow
          searchId="letter-spacing"
          inputId="letter-spacing-input"
          label={gt`Letter spacing`}
          description={gt`Tighter or looser interface and chat text. Code keeps its own.`}
          value={settings.letterSpacing}
          defaultValue={DEFAULT_UNIFIED_SETTINGS.letterSpacing}
          onChange={(letterSpacing) => updateSettings({ letterSpacing })}
          min={MIN_LETTER_SPACING}
          max={MAX_LETTER_SPACING}
          step={2}
          format={(value) => `${value > 0 ? "+" : ""}${(value / 10).toFixed(1)}%`}
        />
        {WINDOW_TRANSPARENCY_SUPPORTED ? (
          <>
            <SettingsSliderRow
              searchId="sidebar-text-opacity"
              inputId="sidebar-text-opacity-input"
              label={gt`Sidebar text opacity (light)`}
              description={gt`How solid sidebar text is over a see-through background in light mode. Icons and menu rows sit a step below.`}
              value={settings.sidebarTextOpacity}
              defaultValue={DEFAULT_UNIFIED_SETTINGS.sidebarTextOpacity}
              onChange={(sidebarTextOpacity) => updateSettings({ sidebarTextOpacity })}
              min={MIN_PRIMARY_TEXT_STRENGTH}
              max={100}
            />
            <SettingsSliderRow
              searchId="sidebar-text-opacity-dark"
              inputId="sidebar-text-opacity-dark-input"
              label={gt`Sidebar text opacity (dark)`}
              description={gt`How solid sidebar text is over a see-through background in dark mode. Icons and menu rows sit a step below.`}
              value={settings.sidebarTextOpacityDark}
              defaultValue={DEFAULT_UNIFIED_SETTINGS.sidebarTextOpacityDark}
              onChange={(sidebarTextOpacityDark) => updateSettings({ sidebarTextOpacityDark })}
              min={MIN_PRIMARY_TEXT_STRENGTH}
              max={100}
            />
          </>
        ) : null}
      </SettingsSection>

      <SettingsSection id="appearance-sidebar" title={gt`Sidebar`}>
        <SettingsRow
          {...searchableSetting("sidebar-pull-requests")}
          description={gt`Show the pull requests button at the bottom of the sidebar.`}
          control={
            <Switch
              checked={settings.sidebarShowPullRequests}
              onCheckedChange={(checked) =>
                updateSettings({ sidebarShowPullRequests: Boolean(checked) })
              }
              aria-label={gt`Show pull requests in sidebar`}
            />
          }
        />
        <SettingsRow
          {...searchableSetting("sidebar-settled-count")}
          description={gt`Show how many chats are settled beside the Settled shelf.`}
          control={
            <Switch
              checked={settings.sidebarShowSettledCount}
              onCheckedChange={(checked) =>
                updateSettings({ sidebarShowSettledCount: Boolean(checked) })
              }
              aria-label={gt`Show settled count in sidebar`}
            />
          }
        />
        <SettingsRow
          {...searchableSetting("sidebar-toggle-static-icon")}
          description={gt`Always show the sidebar button's collapsed icon, instead of switching icons as the sidebar opens and closes.`}
          control={
            <Switch
              checked={settings.sidebarToggleStaticIcon}
              onCheckedChange={(checked) =>
                updateSettings({ sidebarToggleStaticIcon: Boolean(checked) })
              }
              aria-label={gt`Static sidebar button icon`}
            />
          }
        />
      </SettingsSection>

      <SettingsSection id="appearance-chat" title={gt`Chat`}>
        <SettingsSliderRow
          searchId="chat-width"
          inputId="chat-width-input"
          label={gt`Chat width`}
          description={gt`The widest messages and the composer grow, in pixels. Far right fills the window.`}
          value={settings.chatWidth}
          defaultValue={DEFAULT_UNIFIED_SETTINGS.chatWidth}
          onChange={(chatWidth) => updateSettings({ chatWidth })}
          min={MIN_CHAT_WIDTH}
          max={MAX_CHAT_WIDTH}
          step={10}
          format={(value) => (value >= MAX_CHAT_WIDTH ? m(FULL_WIDTH_LABEL) : `${value}px`)}
        />
        <SettingsSliderRow
          searchId="top-bar-blur"
          inputId="top-bar-blur-input"
          label={gt`Top bar blur`}
          description={gt`How much the chat's top bar blurs what scrolls under it.`}
          value={settings.topBarBlur}
          defaultValue={DEFAULT_UNIFIED_SETTINGS.topBarBlur}
          onChange={(topBarBlur) => updateSettings({ topBarBlur })}
          min={0}
          max={MAX_TOP_BAR_BLUR}
          unit="px"
          step={1}
        />
        <SettingsSliderRow
          searchId="top-bar-opacity"
          inputId="top-bar-opacity-input"
          label={gt`Top bar opacity`}
          description={gt`How solid the chat's top bar is over what scrolls under it.`}
          value={settings.topBarOpacity}
          defaultValue={DEFAULT_UNIFIED_SETTINGS.topBarOpacity}
          onChange={(topBarOpacity) => updateSettings({ topBarOpacity })}
          min={0}
          max={100}
        />
        <SettingsRow
          {...searchableSetting("chat-behind-composer")}
          description={gt`Let the conversation run a little into the composer box as it scrolls. Off stops it at the composer's top edge.`}
          resetAction={
            settings.chatScrollsBehindComposer !==
            DEFAULT_UNIFIED_SETTINGS.chatScrollsBehindComposer ? (
              <SettingResetButton
                ariaLabel={gt`Reset chat scrolls behind composer to default`}
                onClick={() =>
                  updateSettings({
                    chatScrollsBehindComposer: DEFAULT_UNIFIED_SETTINGS.chatScrollsBehindComposer,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.chatScrollsBehindComposer}
              onCheckedChange={(checked) =>
                updateSettings({ chatScrollsBehindComposer: Boolean(checked) })
              }
              aria-label={gt`Chat scrolls behind composer`}
            />
          }
        />
        <SettingsRow
          {...searchableSetting("chat-minimap")}
          description={gt`Short lines beside the conversation, one per message you sent. Hover one to preview it, click to jump there.`}
          resetAction={
            settings.chatMinimapVisible !== DEFAULT_UNIFIED_SETTINGS.chatMinimapVisible ? (
              <SettingResetButton
                ariaLabel={gt`Reset chat minimap to default`}
                onClick={() =>
                  updateSettings({
                    chatMinimapVisible: DEFAULT_UNIFIED_SETTINGS.chatMinimapVisible,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.chatMinimapVisible}
              onCheckedChange={(checked) =>
                updateSettings({ chatMinimapVisible: Boolean(checked) })
              }
              aria-label={gt`Chat minimap`}
            />
          }
        />
        <SettingsRow
          {...searchableSetting("chat-changes-card")}
          description={gt`Lists the files the latest changes touched at the end of the chat, with a button to review them.`}
          resetAction={
            settings.chatChangesCardVisible !== DEFAULT_UNIFIED_SETTINGS.chatChangesCardVisible ? (
              <SettingResetButton
                ariaLabel={gt`Reset changed files card to default`}
                onClick={() =>
                  updateSettings({
                    chatChangesCardVisible: DEFAULT_UNIFIED_SETTINGS.chatChangesCardVisible,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.chatChangesCardVisible}
              onCheckedChange={(checked) =>
                updateSettings({ chatChangesCardVisible: Boolean(checked) })
              }
              aria-label={gt`Changed files card`}
            />
          }
        />
        <SettingsRow
          {...searchableSetting("composer-prompt-layout")}
          description={gt`Where a prompt goes once it wraps: above the + and send buttons, or between them.`}
          resetAction={
            settings.composerPromptLayout !== DEFAULT_UNIFIED_SETTINGS.composerPromptLayout ? (
              <SettingResetButton
                ariaLabel={gt`Reset long prompts to default`}
                onClick={() =>
                  updateSettings({
                    composerPromptLayout: DEFAULT_UNIFIED_SETTINGS.composerPromptLayout,
                  })
                }
              />
            ) : null
          }
          control={
            <div className="w-full sm:w-40">
              <Select
                value={settings.composerPromptLayout}
                onValueChange={(value) => {
                  if (value === "stack" || value === "inline")
                    updateSettings({ composerPromptLayout: value });
                }}
              >
                <SelectTrigger size="sm" className="w-full min-w-0" aria-label={gt`Long prompts`}>
                  <SelectValue>
                    {settings.composerPromptLayout === "inline"
                      ? gt`Between buttons`
                      : gt`Above buttons`}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  <SelectItem value="stack">{gt`Above buttons (default)`}</SelectItem>
                  <SelectItem value="inline">{gt`Between buttons`}</SelectItem>
                </SelectPopup>
              </Select>
            </div>
          }
        />
        <SettingsRow
          {...searchableSetting("html-preview-width")}
          description={gt`Let HTML previews in a chat grow wider than its messages, which stay centered.`}
          resetAction={
            settings.htmlPreviewWidth !== DEFAULT_UNIFIED_SETTINGS.htmlPreviewWidth ? (
              <SettingResetButton
                ariaLabel={gt`Reset HTML preview width to default`}
                onClick={() =>
                  updateSettings({ htmlPreviewWidth: DEFAULT_UNIFIED_SETTINGS.htmlPreviewWidth })
                }
              />
            ) : null
          }
          control={
            <div className="w-full sm:w-40">
              <Select
                value={settings.htmlPreviewWidth}
                onValueChange={(value) => {
                  if (value === "chat" || value === "wide" || value === "full")
                    updateSettings({ htmlPreviewWidth: value });
                }}
              >
                <SelectTrigger
                  size="sm"
                  className="w-full min-w-0"
                  aria-label={gt`HTML preview width`}
                >
                  <SelectValue>
                    {m(HTML_PREVIEW_WIDTH_LABELS[settings.htmlPreviewWidth])}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  <SelectItem value="chat">{gt`Match chat (default)`}</SelectItem>
                  <SelectItem value="wide">{m(HTML_PREVIEW_WIDTH_LABELS.wide)}</SelectItem>
                  <SelectItem value="full">{m(HTML_PREVIEW_WIDTH_LABELS.full)}</SelectItem>
                </SelectPopup>
              </Select>
            </div>
          }
        />
        <ThreadDetailsItemsRow />
        <SettingsRow
          {...searchableSetting("effort-display")}
          description={gt`Show reasoning effort in the composer as its name, such as High, or as bars.`}
          resetAction={
            settings.effortDisplay !== DEFAULT_UNIFIED_SETTINGS.effortDisplay ? (
              <SettingResetButton
                ariaLabel={gt`Reset effort display to default`}
                onClick={() =>
                  updateSettings({ effortDisplay: DEFAULT_UNIFIED_SETTINGS.effortDisplay })
                }
              />
            ) : null
          }
          control={
            <div className="w-full sm:w-40">
              <Select
                value={settings.effortDisplay}
                onValueChange={(value) => {
                  if (value === "bars" || value === "label")
                    updateSettings({ effortDisplay: value });
                }}
              >
                <SelectTrigger size="sm" className="w-full min-w-0" aria-label={gt`Effort display`}>
                  <SelectValue>{m(EFFORT_DISPLAY_LABELS[settings.effortDisplay])}</SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  <SelectItem value="label">{gt`Word (default)`}</SelectItem>
                  <SelectItem value="bars">{m(EFFORT_DISPLAY_LABELS.bars)}</SelectItem>
                </SelectPopup>
              </Select>
            </div>
          }
        />
        <SettingsRow
          {...searchableSetting("composer-context")}
          description={gt`Keep branch and worktree controls below the composer after a thread starts.`}
          resetAction={
            settings.persistComposerContextStrip !==
            DEFAULT_UNIFIED_SETTINGS.persistComposerContextStrip ? (
              <SettingResetButton
                ariaLabel={gt`Reset composer context to default`}
                onClick={() =>
                  updateSettings({
                    persistComposerContextStrip:
                      DEFAULT_UNIFIED_SETTINGS.persistComposerContextStrip,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.persistComposerContextStrip}
              onCheckedChange={(checked) =>
                updateSettings({ persistComposerContextStrip: Boolean(checked) })
              }
              aria-label={gt`Keep composer context visible in active threads`}
            />
          }
        />
        <SettingsRow
          {...searchableSetting("composer-placeholder")}
          description={gt`The text in an empty composer. Leave blank for the default.`}
          resetAction={
            settings.composerPlaceholder !== DEFAULT_UNIFIED_SETTINGS.composerPlaceholder ? (
              <SettingResetButton
                ariaLabel={gt`Reset composer placeholder to default`}
                onClick={() =>
                  updateSettings({
                    composerPlaceholder: DEFAULT_UNIFIED_SETTINGS.composerPlaceholder,
                  })
                }
              />
            ) : null
          }
          control={
            <DraftInput
              nativeInput
              size="sm"
              className="w-full sm:w-64"
              aria-label={gt`Composer placeholder`}
              placeholder={m(DEFAULT_COMPOSER_PLACEHOLDER)}
              maxLength={COMPOSER_PLACEHOLDER_MAX_LENGTH}
              value={settings.composerPlaceholder}
              onCommit={(next) => updateSettings({ composerPlaceholder: next.trim() })}
            />
          }
        />
        <SettingsRow
          {...searchableSetting("math-rendering")}
          description={gt`Typeset LaTeX math, such as $x^2$ or \\[x^2\\], in messages and Markdown previews. The composer keeps TeX source editable.`}
          resetAction={
            settings.mathRenderingEnabled !== DEFAULT_UNIFIED_SETTINGS.mathRenderingEnabled ? (
              <SettingResetButton
                ariaLabel={gt`Reset math rendering to default`}
                onClick={() =>
                  updateSettings({
                    mathRenderingEnabled: DEFAULT_UNIFIED_SETTINGS.mathRenderingEnabled,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.mathRenderingEnabled}
              onCheckedChange={(checked) =>
                updateSettings({ mathRenderingEnabled: Boolean(checked) })
              }
              aria-label={gt`Render math`}
            />
          }
        />
      </SettingsSection>

      <SettingsSection id="appearance-interface" title={gt`Settings and motion`}>
        <SettingsRow
          {...searchableSetting("settings-floating-panel")}
          description={gt`Open Settings as a panel floating over the chat, instead of a page that takes over the window.`}
          control={
            <Switch
              checked={settings.settingsFloatingPanel}
              onCheckedChange={(checked) =>
                updateSettings({ settingsFloatingPanel: Boolean(checked) })
              }
              aria-label={gt`Floating settings panel`}
            />
          }
        />
        <SettingsRow
          {...searchableSetting("settings-icon-style")}
          description={gt`Choose how the icons beside each Settings section look.`}
          resetAction={
            settings.settingsIconStyle !== DEFAULT_UNIFIED_SETTINGS.settingsIconStyle ? (
              <SettingResetButton
                ariaLabel={gt`Reset settings icons to default`}
                onClick={() =>
                  updateSettings({ settingsIconStyle: DEFAULT_UNIFIED_SETTINGS.settingsIconStyle })
                }
              />
            ) : null
          }
          control={
            <div className="w-full sm:w-40">
              <Select
                value={settings.settingsIconStyle}
                onValueChange={(value) => {
                  const style = SETTINGS_ICON_STYLES.find((candidate) => candidate === value);
                  if (style) updateSettings({ settingsIconStyle: style });
                }}
              >
                <SelectTrigger size="sm" className="w-full min-w-0" aria-label={gt`Settings icons`}>
                  <SelectValue>
                    {m(SETTINGS_ICON_STYLE_LABELS[settings.settingsIconStyle])}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  {SETTINGS_ICON_STYLES.map((style) => (
                    <SelectItem key={style} value={style}>
                      {m(SETTINGS_ICON_STYLE_LABELS[style])}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
          }
        />
        <SettingsRow
          {...searchableSetting("panel-animations")}
          description={gt`Set how fast panels open and close.`}
          control={
            <div className="grid w-full grid-cols-[5rem_minmax(0,1fr)] items-center gap-3 sm:w-auto sm:grid-cols-[7rem_13rem] sm:gap-4">
              <PanelAnimationsPreview durationMs={settings.panelAnimationDurationMs} />
              <div className="flex w-full items-center gap-3">
                <output
                  className="min-w-16 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs font-medium tabular-nums text-foreground"
                  htmlFor="panel-animation-duration"
                >
                  {settings.panelAnimationDurationMs} ms
                </output>
                <input
                  aria-label={gt`Panel animation duration`}
                  className="settings-slider min-w-0 flex-1"
                  id="panel-animation-duration"
                  max={MAX_PANEL_ANIMATION_DURATION_MS}
                  min={MIN_PANEL_ANIMATION_DURATION_MS}
                  onChange={(event) => {
                    const panelAnimationDurationMs = Number(event.currentTarget.value);
                    if (
                      Number.isInteger(panelAnimationDurationMs) &&
                      panelAnimationDurationMs >= MIN_PANEL_ANIMATION_DURATION_MS &&
                      panelAnimationDurationMs <= MAX_PANEL_ANIMATION_DURATION_MS
                    ) {
                      updateSettings({ panelAnimationDurationMs });
                    }
                  }}
                  step={25}
                  style={panelAnimationDurationSliderStyle}
                  type="range"
                  value={settings.panelAnimationDurationMs}
                />
              </div>
            </div>
          }
          resetAction={
            settings.panelAnimationDurationMs !==
            DEFAULT_UNIFIED_SETTINGS.panelAnimationDurationMs ? (
              <SettingResetButton
                ariaLabel={gt`Reset panel animations to default`}
                onClick={() =>
                  updateSettings({
                    panelAnimationDurationMs: DEFAULT_UNIFIED_SETTINGS.panelAnimationDurationMs,
                  })
                }
              />
            ) : null
          }
        />
      </SettingsSection>

      <EdgePaddingSection />

      <TypographySection />
    </SettingsPageContainer>
  );
}

const EDGE_PADDING_ROWS = [
  {
    key: "sidebarSidePadding",
    searchId: "sidebar-side-padding",
    label: msg("Sidebar side padding"),
    description: msg(
      "From the sidebar's sides to its icons. The window buttons line up with them.",
    ),
  },
  {
    key: "windowTopPadding",
    searchId: "window-top-padding",
    label: msg("Top padding"),
    description: msg("From the window's top to the window buttons; the top bars grow with it."),
  },
  {
    key: "sidebarBottomPadding",
    searchId: "sidebar-bottom-padding",
    label: msg("Sidebar bottom padding"),
    description: msg("From the window's bottom to the sidebar's footer icons."),
  },
  {
    key: "topBarSidePadding",
    searchId: "top-bar-side-padding",
    label: msg("Top bar side padding"),
    description: msg("From the main area's sides to the breadcrumb and the top-right buttons."),
  },
  {
    key: "browserSidePadding",
    searchId: "browser-side-padding",
    label: msg("Browser side padding"),
    description: msg("Sides of the browser's tabs and toolbar."),
  },
] as const;

function EdgePaddingSection() {
  const gt = useGT();
  const m = useMessages();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsSection id="appearance-layout" title={gt`Layout`}>
      {EDGE_PADDING_ROWS.map((row) => (
        <SettingsSliderRow
          key={row.key}
          searchId={row.searchId}
          inputId={`${row.searchId}-input`}
          label={m(row.label)}
          description={m(row.description)}
          value={settings[row.key]}
          defaultValue={DEFAULT_UNIFIED_SETTINGS[row.key]}
          onChange={(value) => updateSettings({ [row.key]: value })}
          min={MIN_EDGE_PADDING}
          max={MAX_EDGE_PADDING}
          unit="px"
          step={1}
        />
      ))}
    </SettingsSection>
  );
}

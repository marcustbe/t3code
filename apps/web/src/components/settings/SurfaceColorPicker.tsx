import { useGT } from "gt-react";
import { useEffect, useRef, useState } from "react";
import { hexToHsv, hsvToHex, type HsvColor } from "../../lib/color";
import { ColorHueSlider, ColorSaturationValuePlane } from "../ui/color-picker";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { createFrameCommitter } from "./ThemeColorPicker";

/** Accepts "#abc", "abc", "#aabbcc" or "aabbcc"; returns lowercase "#aabbcc" or null. */
function parseHex(input: string): string | null {
  const raw = input.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{6}$/.test(raw)) return `#${raw}`;
  if (/^[0-9a-f]{3}$/.test(raw)) return `#${[...raw].map((c) => c + c).join("")}`;
  return null;
}

/**
 * A swatch that opens an in-app picker: the hex field comes first and is focused on open, with the
 * saturation/brightness plane and hue slider below. Replaces the native macOS colour panel, which
 * showed no hex value and lagged behind drags.
 */
export function SurfaceColorPicker({
  ariaLabel,
  value,
  onChange,
}: {
  ariaLabel: string;
  /** Always a "#rrggbb" colour (the caller passes the default while unset). */
  value: string;
  onChange: (value: string) => void;
}) {
  const gt = useGT();
  const hexInputRef = useRef<HTMLInputElement>(null);
  const [hsv, setHsv] = useState(() => hexToHsv(value));
  const [hexDraft, setHexDraft] = useState(value.slice(1));
  const [editingHex, setEditingHex] = useState(false);
  const [syncedValue, setSyncedValue] = useState(value);
  const currentColor = hsvToHex(hsv.h, hsv.s, hsv.v);

  // Follow outside changes (reset, other window) without losing the hue of greys we set ourselves.
  if (syncedValue !== value) {
    setSyncedValue(value);
    if (currentColor !== value) setHsv(hexToHsv(value));
    if (!editingHex) setHexDraft(value.slice(1));
  }

  // Drags fire per pointer move; write the setting at most once per frame.
  const [committer] = useState(createFrameCommitter);
  const flush = committer.flush;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- flushes a pending drag frame on unmount
  useEffect(() => committer.flush, [committer]);

  const commitHsv = (next: HsvColor) => {
    setHsv(next);
    const color = hsvToHex(next.h, next.s, next.v);
    setHexDraft(color.slice(1));
    committer.schedule(color, onChange);
  };

  const handleHexChange = (draft: string) => {
    setHexDraft(draft.replace(/^#/, ""));
    const color = parseHex(draft);
    if (!color) return;
    setHsv(hexToHsv(color));
    onChange(color);
  };

  return (
    <Popover
      onOpenChange={(open) => {
        if (!open) flush();
      }}
    >
      <PopoverTrigger
        render={
          <button
            aria-label={ariaLabel}
            className="relative size-7 shrink-0 cursor-pointer overflow-hidden rounded-md ring-1 ring-foreground/12 ring-inset outline-none focus-visible:ring-2 focus-visible:ring-ring"
            style={{ background: value }}
            type="button"
          />
        }
      />
      <PopoverPopup
        align="end"
        initialFocus={() => {
          // Select the hex so typing replaces it straight away.
          hexInputRef.current?.select();
          return hexInputRef.current;
        }}
        padding="none"
        side="bottom"
        sideOffset={8}
      >
        <div className="grid w-60 gap-3 p-3">
          <label className="flex h-8 min-w-0 items-center gap-2 rounded-lg border border-input bg-background px-2 focus-within:border-ring">
            <span
              className="size-4 shrink-0 rounded-full ring-1 ring-foreground/12 ring-inset"
              style={{ backgroundColor: currentColor }}
            />
            <span className="font-mono text-sm text-muted-foreground">#</span>
            <input
              ref={hexInputRef}
              aria-label={gt("{label} hex value", { label: ariaLabel })}
              autoComplete="off"
              className="h-full min-w-0 flex-1 bg-transparent font-mono text-sm text-foreground uppercase outline-none"
              maxLength={7}
              onBlur={() => {
                setEditingHex(false);
                setHexDraft(currentColor.slice(1));
              }}
              onChange={(event) => handleHexChange(event.currentTarget.value)}
              onFocus={() => setEditingHex(true)}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
              spellCheck={false}
              value={hexDraft}
            />
          </label>
          <ColorSaturationValuePlane
            label={ariaLabel}
            onChange={commitHsv}
            onInteractionEnd={flush}
            value={hsv}
          />
          <ColorHueSlider
            label={gt("{label} hue", { label: ariaLabel })}
            onChange={(h) => commitHsv({ ...hsv, h })}
            onInteractionEnd={flush}
            value={hsv.h}
          />
        </div>
      </PopoverPopup>
    </Popover>
  );
}

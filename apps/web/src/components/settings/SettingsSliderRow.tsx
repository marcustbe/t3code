import type { CSSProperties } from "react";
import { useGT } from "gt-react";
import {
  MAX_WINDOW_SURFACE_OPACITY,
  MIN_WINDOW_SURFACE_OPACITY,
} from "@t3tools/contracts/settings";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useSearchableSetting, type SettingsSearchItemId } from "./settingsSearch";

/** A slider for the transparent window: a surface's opacity (0–100%) or the blur behind it. */
export function SettingsSliderRow({
  searchId,
  inputId,
  label,
  description,
  value,
  defaultValue,
  onChange,
  min = MIN_WINDOW_SURFACE_OPACITY,
  max = MAX_WINDOW_SURFACE_OPACITY,
  unit = "%",
  step = 1,
  ticks = false,
  format,
}: {
  searchId: SettingsSearchItemId;
  inputId: string;
  label: string;
  description: string;
  value: number;
  defaultValue: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  unit?: string;
  step?: number;
  /** A dot on the track at every step, for sliders with a few named stops (font weight). */
  ticks?: boolean;
  format?: (value: number) => string;
}) {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const ratio = (value - min) / (max - min);
  const sliderStyle = {
    "--settings-slider-progress": `${ratio * 100}%`,
    // The fill ends under the 20px knob's centre.
    "--settings-slider-fill-offset": `${10 - ratio * 20}px`,
  } as CSSProperties;
  return (
    <SettingsRow
      {...searchableSetting(searchId)}
      description={description}
      resetAction={
        value !== defaultValue ? (
          <SettingResetButton
            ariaLabel={gt("Reset {title} to default", { title: label })}
            onClick={() => onChange(defaultValue)}
          />
        ) : null
      }
      control={
        <div className="flex w-full items-center gap-3 sm:w-52">
          <output
            className="min-w-12 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs font-medium tabular-nums text-foreground"
            htmlFor={inputId}
          >
            {format ? format(value) : `${value}${unit}`}
          </output>
          <div className="relative flex min-w-0 flex-1 items-center">
            <input
              aria-label={label}
              className="settings-slider min-w-0 flex-1"
              id={inputId}
              max={max}
              min={min}
              onChange={(event) => {
                const next = Number(event.currentTarget.value);
                if (Number.isInteger(next) && next >= min && next <= max) {
                  onChange(next);
                }
              }}
              step={step}
              style={sliderStyle}
              type="range"
              value={value}
            />
            {ticks ? <SliderTicks min={min} max={max} step={step} value={value} /> : null}
          </div>
        </div>
      }
    />
  );
}

/** Dots over the track at each step, lined up with the knob's centre (10px in from either end). The
 *  one under the knob is skipped; dots on the fill are white, the rest the empty track's tone. */
function SliderTicks({
  min,
  max,
  step,
  value,
}: {
  min: number;
  max: number;
  step: number;
  value: number;
}) {
  const count = Math.round((max - min) / step) + 1;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-[10px] inset-y-0">
      {Array.from({ length: count }, (_, index) => {
        const stop = min + index * step;
        if (stop === value) return null;
        return (
          <span
            key={stop}
            className={
              stop < value
                ? "absolute top-1/2 size-[3px] -translate-1/2 rounded-full bg-white/70"
                : "absolute top-1/2 size-[3px] -translate-1/2 rounded-full bg-foreground/35"
            }
            style={{ left: `${(index / (count - 1)) * 100}%` }}
          />
        );
      })}
    </div>
  );
}

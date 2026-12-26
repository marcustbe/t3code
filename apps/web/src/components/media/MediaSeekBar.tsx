import { useGT } from "gt-react";
import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";

import { cn } from "../../lib/utils";
import { WAVE_BARS } from "./audioPeaks";

export function mediaTime(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

function progressOf(elapsed: number, duration: number) {
  return duration > 0 ? Math.min(1, elapsed / duration) : 0;
}

function seekTo(element: HTMLMediaElement, seconds: number) {
  element.currentTime = seconds;
  return element.currentTime;
}

/** The seekable stretch every player shares; `children` or `className` draw it. */
export function MediaSeekBar({
  media,
  name,
  duration,
  elapsed,
  playing,
  disabled,
  className,
  children,
  onSeek,
}: {
  readonly media: RefObject<HTMLMediaElement | null>;
  readonly name: string;
  readonly duration: number;
  readonly elapsed: number;
  readonly playing: boolean;
  readonly disabled: boolean;
  readonly className: string;
  readonly children?: ReactNode;
  readonly onSeek: (seconds: number) => void;
}) {
  const gt = useGT();
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLSpanElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- timeupdate fires four times a second, which makes a short clip's progress jump
  useEffect(() => {
    if (!playing || duration <= 0) return;
    const view = input.current?.ownerDocument.defaultView ?? window;
    let painted = -1;
    let frame = view.requestAnimationFrame(function follow() {
      const element = media.current;
      const bar = input.current;
      if (element && bar) {
        // Steps of a thousandth, so a long recording repaints a few times a second at most.
        const step = Math.round(progressOf(element.currentTime, duration) * 1000);
        if (step !== painted) {
          painted = step;
          bar.value = String(element.currentTime);
          root.current?.style.setProperty("--media-progress", `${step / 10}%`);
        }
      }
      frame = view.requestAnimationFrame(follow);
    });
    return () => view.cancelAnimationFrame(frame);
  }, [playing, duration, media]);

  return (
    <span
      ref={root}
      className={cn("media-seek", className)}
      style={{ "--media-progress": `${progressOf(elapsed, duration) * 100}%` } as CSSProperties}
    >
      {children}
      <input
        ref={input}
        type="range"
        min={0}
        max={duration}
        step="any"
        value={Math.min(elapsed, duration)}
        disabled={disabled || duration <= 0}
        aria-label={gt`Seek ${{ name }}`}
        aria-valuetext={gt`${{ elapsed: mediaTime(elapsed) }} of ${{ duration: mediaTime(duration) }}`}
        onChange={(event) => {
          if (!media.current) return;
          onSeek(seekTo(media.current, Number(event.currentTarget.value)));
        }}
        // A focused input keeps typing from reaching the composer, so a mouse drag gives focus back.
        onPointerUp={(event) => event.currentTarget.blur()}
      />
    </span>
  );
}

const FLAT_WAVE: readonly number[] = Array.from({ length: WAVE_BARS }, () => 0);
const BAR_WIDTH = 2;

function WaveBars({ peaks, className }: { peaks: readonly number[]; className: string }) {
  return (
    <svg aria-hidden className={className}>
      {peaks.map((peak, bar) => {
        const height = Math.max(10, peak * 100);
        const along = bar / (peaks.length - 1);
        return (
          <rect
            // oxlint-disable-next-line react/no-array-index-key -- a bar is its place in the clip
            key={bar}
            x={`${along * 100}%`}
            y={`${(100 - height) / 2}%`}
            width={BAR_WIDTH}
            height={`${height}%`}
            rx={BAR_WIDTH / 2}
            transform={`translate(${-along * BAR_WIDTH} 0)`}
          />
        );
      })}
    </svg>
  );
}

/** A clip's waveform, filled up to where it is playing. A row of dots until its loudness is known. */
export function MediaWave({ peaks }: { readonly peaks: readonly number[] | null }) {
  return (
    <>
      <WaveBars peaks={peaks ?? FLAT_WAVE} className="media-wave" />
      <WaveBars peaks={peaks ?? FLAT_WAVE} className="media-wave media-wave-played" />
    </>
  );
}

import { useGT } from "gt-react";
import { useEffect, useRef, type CSSProperties, type RefObject } from "react";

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

/** The draggable line every player shares, in the colour of the text around it. */
export function MediaSeekBar({
  media,
  name,
  duration,
  elapsed,
  playing,
  disabled,
  onSeek,
}: {
  readonly media: RefObject<HTMLMediaElement | null>;
  readonly name: string;
  readonly duration: number;
  readonly elapsed: number;
  readonly playing: boolean;
  readonly disabled: boolean;
  readonly onSeek: (seconds: number) => void;
}) {
  const gt = useGT();
  const input = useRef<HTMLInputElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- timeupdate fires four times a second, which makes a short clip's line jump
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
          bar.style.setProperty("--media-progress", `${step / 10}%`);
        }
      }
      frame = view.requestAnimationFrame(follow);
    });
    return () => view.cancelAnimationFrame(frame);
  }, [playing, duration, media]);

  return (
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
      className="media-seek"
      style={{ "--media-progress": `${progressOf(elapsed, duration) * 100}%` } as CSSProperties}
      onChange={(event) => {
        if (!media.current) return;
        onSeek(seekTo(media.current, Number(event.currentTarget.value)));
      }}
      // A focused input keeps typing from reaching the composer, so a mouse drag gives focus back.
      onPointerUp={(event) => event.currentTarget.blur()}
    />
  );
}

import { MaximizeIcon, PauseIcon, PlayIcon, Volume2Icon, VolumeXIcon } from "lucide-react";
import { useGT } from "gt-react";
import { useState, type RefObject } from "react";

import { observeResize } from "../../lib/observeResize";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { MediaSeekBar, mediaTime } from "./MediaSeekBar";

type FullscreenVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

export function toggleVideo(video: HTMLVideoElement | null) {
  if (!video) return;
  if (!video.paused) video.pause();
  // A failed load reports itself through the element's error event.
  else void video.play().catch(() => undefined);
}

export function enterVideoFullscreen(video: FullscreenVideo | null) {
  if (!video) return;
  // iPhones can only make the video itself fullscreen, through their own method.
  if (typeof video.requestFullscreen === "function")
    void video.requestFullscreen().catch(() => undefined);
  else video.webkitEnterFullscreen?.();
}

function setVideoMuted(video: HTMLVideoElement | null, muted: boolean) {
  if (!video) return;
  if (!muted && video.volume === 0) video.volume = 1;
  video.muted = muted;
}

/** Lays the controls over the picture itself: a player can be wider or taller than its video. */
function coverVideo(cover: HTMLSpanElement, video: HTMLVideoElement) {
  const place = () => {
    cover.style.left = `${video.offsetLeft}px`;
    cover.style.top = `${video.offsetTop}px`;
    cover.style.width = `${video.offsetWidth}px`;
    cover.style.height = `${video.offsetHeight}px`;
  };
  place();
  return observeResize(cover.parentElement ? [video, cover.parentElement] : video, place);
}

/** Ghost's own controls over an inline video. Fullscreen keeps the browser's. */
export function VideoControls({
  video,
  name,
  playing,
  hidden,
}: {
  readonly video: RefObject<HTMLVideoElement | null>;
  readonly name: string;
  readonly playing: boolean;
  readonly hidden: boolean;
}) {
  const gt = useGT();
  const [duration, setDuration] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [muted, setMuted] = useState(false);
  const [waiting, setWaiting] = useState(false);

  const attach = (cover: HTMLSpanElement) => {
    const element = video.current;
    if (!element) return;
    const sync = () => {
      setDuration(Number.isFinite(element.duration) ? element.duration : 0);
      setElapsed(element.currentTime);
      setMuted(element.muted || element.volume === 0);
    };
    const wait = () => setWaiting(true);
    const ready = () => setWaiting(false);
    const syncEvents = ["loadedmetadata", "durationchange", "timeupdate", "seeked", "volumechange"];
    const readyEvents = ["playing", "canplay", "pause", "emptied"];
    for (const event of syncEvents) element.addEventListener(event, sync);
    for (const event of readyEvents) element.addEventListener(event, ready);
    element.addEventListener("waiting", wait);
    sync();
    const stopCovering = coverVideo(cover, element);
    return () => {
      for (const event of syncEvents) element.removeEventListener(event, sync);
      for (const event of readyEvents) element.removeEventListener(event, ready);
      element.removeEventListener("waiting", wait);
      stopCovering();
    };
  };

  return (
    <span
      ref={attach}
      className="@container pointer-events-none absolute flex items-end p-2"
      data-thread-find-ignore
    >
      <span
        role="group"
        aria-label={gt`Video controls`}
        className={cn(
          "surface-glass pointer-events-auto flex h-8 w-full min-w-0 items-center gap-1.5 rounded-full px-1 text-foreground shadow-(--hairline-edge-shadow) transition-opacity duration-150 focus-within:opacity-100 motion-reduce:transition-none",
          hidden && "pointer-events-none opacity-0",
        )}
      >
        <Button
          variant="ghost"
          size="icon-xs-round"
          aria-label={playing ? gt`Pause ${{ name }}` : gt`Play ${{ name }}`}
          onClick={() => toggleVideo(video.current)}
        >
          {waiting ? (
            <Spinner aria-hidden />
          ) : playing ? (
            <PauseIcon aria-hidden className="fill-current" />
          ) : (
            <PlayIcon aria-hidden className="fill-current" />
          )}
        </Button>
        <MediaSeekBar
          media={video}
          name={name}
          duration={duration}
          elapsed={elapsed}
          playing={playing}
          disabled={false}
          onSeek={setElapsed}
        />
        <span
          dir="ltr"
          className="min-w-8 shrink-0 text-end text-xs text-muted-foreground tabular-nums @max-[11rem]:hidden"
        >
          {mediaTime(elapsed > 0 || playing ? elapsed : duration)}
        </span>
        <span className="flex shrink-0 items-center">
          <Button
            variant="ghost"
            size="icon-xs-round"
            aria-label={muted ? gt`Unmute ${{ name }}` : gt`Mute ${{ name }}`}
            onClick={() => setVideoMuted(video.current, !muted)}
          >
            {muted ? <VolumeXIcon aria-hidden /> : <Volume2Icon aria-hidden />}
          </Button>
          <Button
            variant="ghost"
            size="icon-xs-round"
            aria-label={gt`Show ${{ name }} in full screen`}
            onClick={() => enterVideoFullscreen(video.current)}
          >
            <MaximizeIcon aria-hidden />
          </Button>
        </span>
      </span>
    </span>
  );
}

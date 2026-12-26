import { MaximizeIcon, PauseIcon, PlayIcon, Volume2Icon, VolumeXIcon } from "lucide-react";
import { useGT } from "gt-react";
import { useState, type RefObject } from "react";

import { observeResize } from "../../lib/observeResize";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { MediaSeekBar } from "./MediaSeekBar";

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
    cover.style.borderRadius = getComputedStyle(video).borderRadius;
  };
  place();
  return observeResize(cover.parentElement ? [video, cover.parentElement] : video, place);
}

/**
 * Play in the middle, sound in the corner and the progress along the bottom edge, so the picture
 * stays clear. Fullscreen keeps the browser's controls.
 */
export function VideoControls({
  video,
  name,
  playing,
  idle,
}: {
  readonly video: RefObject<HTMLVideoElement | null>;
  readonly name: string;
  readonly playing: boolean;
  /** The pointer is away, or has rested on the video for a while. */
  readonly idle: boolean;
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

  const buttonsClassName = cn(
    "pointer-events-auto absolute flex gap-1.5 transition-opacity duration-150 focus-within:opacity-100 motion-reduce:transition-none",
    playing && idle && !waiting && "pointer-events-none opacity-0",
  );

  return (
    <span
      ref={attach}
      role="group"
      aria-label={gt`Video controls`}
      className="pointer-events-none absolute overflow-hidden"
      data-thread-find-ignore
    >
      <span className={cn(buttonsClassName, "top-1/2 left-1/2 -translate-1/2")}>
        <Button
          variant="media-close"
          size="icon-media"
          aria-label={playing ? gt`Pause ${{ name }}` : gt`Play ${{ name }}`}
          onClick={() => toggleVideo(video.current)}
        >
          {waiting ? (
            <Spinner aria-hidden />
          ) : playing ? (
            <PauseIcon aria-hidden className="fill-current" />
          ) : (
            <PlayIcon aria-hidden className="translate-x-px fill-current" />
          )}
        </Button>
      </span>
      <span className={cn(buttonsClassName, "end-2.5 bottom-4")}>
        <span
          className={cn(
            "transition-opacity duration-150 focus-within:opacity-100 motion-reduce:transition-none pointer-coarse:opacity-100",
            idle && "opacity-0",
          )}
        >
          <Button
            variant="media-close"
            size="icon-sm-pill"
            aria-label={gt`Show ${{ name }} in full screen`}
            onClick={() => enterVideoFullscreen(video.current)}
          >
            <MaximizeIcon aria-hidden className="size-3.5" />
          </Button>
        </span>
        <Button
          variant="media-close"
          size="icon-sm-pill"
          aria-label={muted ? gt`Unmute ${{ name }}` : gt`Mute ${{ name }}`}
          onClick={() => setVideoMuted(video.current, !muted)}
        >
          {muted ? (
            <VolumeXIcon aria-hidden className="size-3.5" />
          ) : (
            <Volume2Icon aria-hidden className="size-3.5" />
          )}
        </Button>
      </span>
      <MediaSeekBar
        media={video}
        name={name}
        duration={duration}
        elapsed={elapsed}
        playing={playing}
        disabled={false}
        className="media-seek-edge pointer-events-auto"
        onSeek={setElapsed}
      />
    </span>
  );
}

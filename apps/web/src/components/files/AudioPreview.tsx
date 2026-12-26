import { LoaderCircleIcon, PauseIcon, PlayIcon, TriangleAlertIcon } from "lucide-react";
import { useGT } from "gt-react";
import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { audioMimeTypeFromExtension } from "@t3tools/shared/mediaPreview";

import { useStableCallback } from "~/hooks/useStableCallback";
import { cn } from "~/lib/utils";
import { ContextChip, ContextChipAction, ContextChipLabel } from "../ContextChip";
import { claimExclusivePlayback } from "../media/exclusivePlayback";
import { useAudioPeaks } from "../media/audioPeaks";
import { MediaSeekBar, MediaWave, mediaTime } from "../media/MediaSeekBar";
import { middleTruncateAttachmentName } from "../composerInlineChip";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

export const AudioPreviewUnmountContext = createContext<((audio: HTMLAudioElement) => void) | null>(
  null,
);

/**
 * Chromium has no AIFF demuxer, so a known audio extension does not make a file playable.
 * A declared alias the browser does not recognize (`audio/wave`) falls back to the extension.
 */
export function browserCanPlayAudio(file: { readonly name: string; readonly mimeType?: string }) {
  const mime = file.mimeType?.split(";", 1)[0]?.trim().toLowerCase();
  const audio = document.createElement("audio");
  if (mime?.startsWith("audio/") && audio.canPlayType(mime) !== "") return true;
  const type = audioMimeTypeFromExtension(file.name.slice(file.name.lastIndexOf(".")));
  return type === null ? !mime?.startsWith("audio/") : audio.canPlayType(type) !== "";
}

type AudioPreviewProps = {
  readonly src: string;
  readonly name: string;
  readonly revision?: string | null;
  readonly onError?: () => void;
  readonly compact?: boolean;
  readonly variant?: "chip" | "bubble" | "card";
  /** Off where the place already names the clip, such as a question's option. */
  readonly showName?: boolean | undefined;
  readonly failed?: boolean;
  readonly onOpen?: (() => void) | undefined;
  readonly onRetry?: () => void;
};

export function AudioPreview(props: AudioPreviewProps) {
  return props.compact ? (
    <AudioChip key={`${props.revision ?? props.src}:${!!props.failed}`} {...props} />
  ) : (
    <StandardAudioPreview {...props} />
  );
}

function StandardAudioPreview(props: AudioPreviewProps) {
  const gt = useGT();
  const onUnmount = useContext(AudioPreviewUnmountContext);
  const audio = useRef<HTMLAudioElement | null>(null);
  const audioRef = useStableCallback((element: HTMLAudioElement | null) => {
    audio.current = element;
    if (element)
      return () => {
        audio.current = null;
        onUnmount?.(element);
      };
  });
  const [loadedSource, setLoadedSource] = useState<{ src: string; revision: string } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const revision = props.revision ?? null;
  // Changed files load once playback pauses.
  if (loadedSource !== null && loadedSource.revision !== revision && !playing) {
    setLoadedSource(revision === null ? null : { src: props.src, revision });
  }
  const src = loadedSource?.src ?? props.src;
  const peaks = useAudioPeaks(loadedSource?.revision ?? revision ?? src, src, duration);
  const fail = () => {
    setPlaying(false);
    setLoadedSource(null);
    if (src === props.src) props.onError?.();
  };
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center p-6">
      <div className={cn(AUDIO_BUBBLE_CLASS_NAME, "max-w-xl")}>
        <AudioTransport
          audio={audio}
          name={props.name}
          peaks={peaks}
          actionLabel={
            playing ? gt`Pause ${{ name: props.name }}` : gt`Play ${{ name: props.name }}`
          }
          icon={
            playing ? <PauseIcon className="fill-current" /> : <PlayIcon className="fill-current" />
          }
          playing={playing}
          duration={duration}
          elapsed={elapsed}
          disabled={false}
          onToggle={() => togglePlayback(audio.current, fail)}
          onSeek={setElapsed}
        />
        <audio
          ref={audioRef}
          hidden
          preload="metadata"
          src={src}
          aria-label={props.name}
          onLoadedMetadata={(event) => {
            setElapsed(event.currentTarget.currentTime);
            if (revision !== null && loadedSource === null) setLoadedSource({ src, revision });
          }}
          onDurationChange={(event) => setDuration(finiteDuration(event.currentTarget))}
          onTimeUpdate={(event) => setElapsed(event.currentTarget.currentTime)}
          onPlay={(event) => {
            claimExclusivePlayback(event.currentTarget);
            setPlaying(true);
          }}
          onPause={() => setPlaying(false)}
          onEnded={(event) => {
            event.currentTarget.currentTime = 0;
            setPlaying(false);
          }}
          onError={fail}
        />
      </div>
    </div>
  );
}

function finiteDuration(audio: HTMLAudioElement) {
  return Number.isFinite(audio.duration) ? audio.duration : 0;
}

function togglePlayback(audio: HTMLAudioElement | null, onError: () => void) {
  if (!audio) return;
  if (!audio.paused) audio.pause();
  else
    void audio.play().catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === "AbortError")) onError();
    });
}

const AUDIO_BUBBLE_CLASS_NAME =
  "flex w-full items-center gap-2.5 rounded-full bg-foreground/6 py-1.5 ps-1.5 pe-4";

/** A voice message: a round play button, the waveform under the name when there is one, the time. */
function AudioTransport(props: {
  readonly audio: { readonly current: HTMLAudioElement | null };
  readonly name: string;
  readonly peaks: readonly number[] | null;
  readonly actionLabel: string;
  readonly icon: ReactNode;
  readonly label?: ReactNode;
  readonly status?: string | undefined;
  readonly playing: boolean;
  readonly duration: number;
  readonly elapsed: number;
  readonly disabled: boolean;
  readonly seekDisabled?: boolean;
  readonly onToggle: () => void;
  readonly onSeek: (seconds: number) => void;
}) {
  const { duration, elapsed, playing } = props;
  // One time at a time, so the waveform keeps its length: the total at rest, then the position.
  const time = mediaTime(elapsed > 0 || playing ? elapsed : duration);
  return (
    <>
      <Button
        variant="contrast"
        size="icon-sm-pill"
        aria-label={props.actionLabel}
        disabled={props.disabled}
        onClick={props.onToggle}
      >
        {props.icon}
      </Button>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        {props.label}
        <MediaSeekBar
          media={props.audio}
          name={props.name}
          duration={duration}
          elapsed={elapsed}
          playing={playing}
          disabled={props.disabled || props.seekDisabled === true}
          className={props.label ? "h-4.5" : "h-5.5"}
          onSeek={props.onSeek}
        >
          <MediaWave peaks={props.peaks} />
        </MediaSeekBar>
      </span>
      <span
        dir="ltr"
        className="min-w-8 shrink-0 text-end text-xs text-muted-foreground tabular-nums"
      >
        {props.status ?? time}
      </span>
    </>
  );
}

function AudioChip(props: AudioPreviewProps) {
  const gt = useGT();
  const audio = useRef<HTMLAudioElement | null>(null);
  const onUnmount = useContext(AudioPreviewUnmountContext);
  const [loadedSource, setLoadedSource] = useState<string | null>(null);
  const src = loadedSource ?? props.src;
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);
  const [duration, setDuration] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const audioRef = useStableCallback((element: HTMLAudioElement | null) => {
    audio.current = element;
    if (element)
      return () => {
        element.pause();
        onUnmount?.(element);
        audio.current = null;
      };
  });
  const peaks = useAudioPeaks(
    props.revision ?? src,
    props.variant === "card" && !props.failed ? src : "",
    duration,
  );
  const loading = !props.failed && !ready;
  const open = props.onOpen ?? (props.failed ? props.onRetry : undefined);
  const actionLabel = props.failed
    ? props.onOpen
      ? gt`Audio unavailable. Open ${{ name: props.name }}`
      : gt`Audio unavailable. Retry ${{ name: props.name }}`
    : loading
      ? gt`Loading ${{ name: props.name }}`
      : playing
        ? gt`Pause ${{ name: props.name }}`
        : gt`Play ${{ name: props.name }}`;
  const Icon = props.failed
    ? TriangleAlertIcon
    : loading
      ? LoaderCircleIcon
      : playing
        ? PauseIcon
        : PlayIcon;

  const progress = duration > 0 ? Math.min(100, (elapsed / duration) * 100) : 0;
  const toggle = () => {
    if (props.failed) {
      open?.();
      return;
    }
    togglePlayback(audio.current, () => props.onError?.());
  };
  const timeLabel = props.failed
    ? gt`Unavailable`
    : loading
      ? "..."
      : duration > 0
        ? elapsed > 0 || playing
          ? `${mediaTime(elapsed)} / ${mediaTime(duration)}`
          : mediaTime(duration)
        : mediaTime(elapsed);
  const audioElement =
    props.src && !props.failed ? (
      <audio
        ref={audioRef}
        hidden
        preload="metadata"
        src={src}
        aria-label={props.name}
        onLoadedMetadata={(event) => {
          setLoadedSource(src);
          setReady(true);
          setDuration(finiteDuration(event.currentTarget));
        }}
        onLoadedData={() => setReady(true)}
        onCanPlay={() => setReady(true)}
        onDurationChange={(event) => setDuration(finiteDuration(event.currentTarget))}
        onTimeUpdate={(event) => setElapsed(event.currentTarget.currentTime)}
        onPlay={(event) => {
          claimExclusivePlayback(event.currentTarget);
          setPlaying(true);
        }}
        onPause={() => setPlaying(false)}
        onEnded={(event) => {
          event.currentTarget.currentTime = 0;
          setPlaying(false);
        }}
        onError={() => {
          if (src === props.src) props.onError?.();
          else {
            setPlaying(false);
            setReady(false);
            setLoadedSource(null);
          }
        }}
      />
    ) : null;

  if (props.variant === "card") {
    const named = props.showName !== false;
    const nameClassName = "truncate text-start text-xs font-medium text-foreground";
    const bubbleClassName = cn(AUDIO_BUBBLE_CLASS_NAME, "max-w-[min(100%,30rem)]");
    const content = (
      <>
        <AudioTransport
          audio={audio}
          name={props.name}
          peaks={peaks}
          actionLabel={actionLabel}
          icon={
            loading && props.src ? (
              <Spinner aria-hidden />
            ) : (
              <Icon aria-hidden className={cn(!props.failed && !loading && "fill-current")} />
            )
          }
          label={
            !named ? null : open ? (
              <button
                type="button"
                className={cn(
                  nameClassName,
                  "max-w-full cursor-pointer self-start rounded-sm focus-visible:outline-2 focus-visible:outline-foreground",
                )}
                onClick={open}
                aria-label={
                  props.failed && !props.onOpen
                    ? gt`Retry ${{ name: props.name }}`
                    : gt`Preview ${{ name: props.name }}`
                }
              >
                {props.name}
              </button>
            ) : (
              <span className={nameClassName}>{props.name}</span>
            )
          }
          status={props.failed ? timeLabel : loading ? "" : undefined}
          playing={playing}
          duration={duration}
          elapsed={elapsed}
          disabled={loading}
          seekDisabled={props.failed === true}
          onToggle={toggle}
          onSeek={setElapsed}
        />
        {audioElement}
      </>
    );
    if (!named) return <span className={bubbleClassName}>{content}</span>;
    return (
      <Tooltip>
        <TooltipTrigger render={<span className={bubbleClassName} />}>{content}</TooltipTrigger>
        <TooltipPopup side="top">
          {props.failed ? gt`Audio unavailable. Open the file or retry playback.` : props.name}
        </TooltipPopup>
      </Tooltip>
    );
  }

  return (
    <ContextChip
      kind="file"
      {...(props.failed ? { state: "invalid" as const } : {})}
      {...(props.variant === "bubble" ? { shape: "bubble" as const } : {})}
      className="relative isolate overflow-hidden"
      title={props.failed ? gt`Audio unavailable. Open the file or retry playback.` : props.name}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 -z-10 bg-(--context-chip-accent)/17"
        style={{ width: `${progress}%` }}
      />
      <ContextChipAction
        className="ml-0 [&_svg]:size-[1em]"
        aria-label={actionLabel}
        disabled={loading}
        onClick={toggle}
      >
        {loading && props.src ? <Spinner aria-hidden /> : <Icon aria-hidden />}
      </ContextChipAction>
      <ContextChipLabel className={props.variant === "bubble" ? "flex-1" : "max-w-72"}>
        {open ? (
          <button
            type="button"
            className="block max-w-full cursor-pointer truncate rounded-sm text-left focus-visible:outline-2 focus-visible:outline-foreground"
            onClick={open}
            aria-label={
              props.failed && !props.onOpen
                ? gt`Retry ${{ name: props.name }}`
                : gt`Preview ${{ name: props.name }}`
            }
          >
            {middleTruncateAttachmentName(props.name)}
          </button>
        ) : (
          middleTruncateAttachmentName(props.name)
        )}
      </ContextChipLabel>
      <span dir="ltr" className="shrink-0 self-baseline text-3xs text-current">
        {timeLabel}
      </span>
      {audioElement}
    </ContextChip>
  );
}

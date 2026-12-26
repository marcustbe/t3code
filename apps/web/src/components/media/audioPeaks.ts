import { useEffect, useState } from "react";

export const WAVE_BARS = 56;

// Drawing a waveform means downloading and decoding the whole file, so long recordings go without.
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_SECONDS = 15 * 60;
const MAX_CACHED = 200;

const cache = new Map<string, Promise<readonly number[] | null>>();

function peaksOf(samples: Float32Array): readonly number[] {
  const size = Math.max(1, Math.floor(samples.length / WAVE_BARS));
  const levels = Array.from({ length: WAVE_BARS }, (_, bar) => {
    let sum = 0;
    for (let index = bar * size; index < (bar + 1) * size; index += 1) {
      sum += Math.abs(samples[index] ?? 0);
    }
    return sum / size;
  });
  const loudest = Math.max(...levels);
  // Speech is mostly quiet; the power lifts it so the pauses still stand out.
  return levels.map((level) => (loudest > 0 ? (level / loudest) ** 0.7 : 0));
}

async function decodePeaks(src: string): Promise<readonly number[] | null> {
  const request = new AbortController();
  const response = await fetch(src, { signal: request.signal });
  if (!response.ok || Number(response.headers.get("content-length") ?? 0) > MAX_BYTES) {
    request.abort();
    return null;
  }
  // The lowest rate every browser decodes to keeps a long clip small in memory.
  const context = new OfflineAudioContext(1, 1, 8000);
  const audio = await context.decodeAudioData(await response.arrayBuffer());
  return peaksOf(audio.getChannelData(0));
}

function loadPeaks(key: string, src: string) {
  const cached = cache.get(key);
  if (cached) return cached;
  // Another site's file can refuse to be read, and still plays.
  const peaks = decodePeaks(src).catch(() => null);
  cache.set(key, peaks);
  const oldest = cache.keys().next().value;
  if (cache.size > MAX_CACHED && oldest !== undefined) cache.delete(oldest);
  return peaks;
}

/** How loud a clip is along its length, 0 to 1, or null while unknown. */
export function useAudioPeaks(key: string, src: string, duration: number) {
  const [loaded, setLoaded] = useState<{ key: string; peaks: readonly number[] | null } | null>(
    null,
  );
  const wanted = src !== "" && duration > 0 && duration <= MAX_SECONDS;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the loudness comes from decoding the file, outside React
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    void loadPeaks(key, src).then((peaks) => {
      if (current) setLoaded({ key, peaks });
    });
    return () => {
      current = false;
    };
  }, [wanted, key, src]);
  return loaded?.key === key ? loaded.peaks : null;
}

// Beyond this many differing lines the diff gives up on aligning the changed middle.
const MAX_EDIT_DISTANCE = 2_000;

/**
 * Line-based 3-way merge. Changes from both sides are kept; where both changed the same lines
 * differently, ours come first and then theirs, so no text is ever dropped.
 */
export function mergeDocText(
  base: string,
  ours: string,
  theirs: string,
  conflicts: "keepBoth" | "ours" = "keepBoth",
): string {
  if (ours === theirs || theirs === base) return ours;
  if (ours === base) return theirs;
  const baseLines = base.split("\n");
  const oursLines = ours.split("\n");
  const theirsLines = theirs.split("\n");
  const toOurs = matchLines(baseLines, oursLines);
  const toTheirs = matchLines(baseLines, theirsLines);

  const out: string[] = [];
  let i = 0;
  let a = 0;
  let b = 0;
  while (i < baseLines.length || a < oursLines.length || b < theirsLines.length) {
    if (i < baseLines.length && toOurs[i] === a && toTheirs[i] === b) {
      out.push(baseLines[i]!);
      i++;
      a++;
      b++;
      continue;
    }
    // The next base line both sides still have marks the end of this hunk.
    let k = i;
    while (k < baseLines.length && (toOurs[k]! < a || toTheirs[k]! < b)) k++;
    const aEnd = k < baseLines.length ? toOurs[k]! : oursLines.length;
    const bEnd = k < baseLines.length ? toTheirs[k]! : theirsLines.length;
    out.push(
      ...mergeHunk(
        baseLines.slice(i, k),
        oursLines.slice(a, aEnd),
        theirsLines.slice(b, bEnd),
        conflicts,
      ),
    );
    i = k;
    a = aEnd;
    b = bEnd;
  }
  return out.join("\n");
}

function mergeHunk(
  base: string[],
  ours: string[],
  theirs: string[],
  conflicts: "keepBoth" | "ours",
): string[] {
  const oursChanged = !sameLines(base, ours);
  const theirsChanged = !sameLines(base, theirs);
  if (!theirsChanged) return ours;
  if (!oursChanged) return theirs;
  if (sameLines(ours, theirs) || conflicts === "ours") return ours;
  // Keep shared leading and trailing lines once.
  let head = 0;
  while (head < ours.length && head < theirs.length && ours[head] === theirs[head]) head++;
  let tail = 0;
  while (
    tail < ours.length - head &&
    tail < theirs.length - head &&
    ours[ours.length - 1 - tail] === theirs[theirs.length - 1 - tail]
  )
    tail++;
  return [
    ...ours.slice(0, ours.length - tail),
    ...theirs.slice(head, theirs.length - tail),
    ...ours.slice(ours.length - tail),
  ];
}

function sameLines(a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean {
  return a.length === b.length && a.every((line, index) => line === b[index]);
}

/**
 * For each line of `a`, the index of the line of `b` it lines up with (longest common
 * subsequence, Myers), or -1. Matched indexes increase monotonically.
 */
export function matchLines(a: ReadonlyArray<string>, b: ReadonlyArray<string>): Int32Array {
  const matches = new Int32Array(a.length).fill(-1);
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    matches[prefix] = prefix;
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    matches[a.length - 1 - suffix] = b.length - 1 - suffix;
    suffix++;
  }
  const n = a.length - prefix - suffix;
  const m = b.length - prefix - suffix;
  if (n === 0 || m === 0) return matches;

  const max = n + m;
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  const same = (x: number, y: number) => a[prefix + x] === b[prefix + y];
  let found = -1;
  for (let d = 0; d <= Math.min(max, MAX_EDIT_DISTANCE) && found === -1; d++) {
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!)
          ? v[offset + k + 1]!
          : v[offset + k - 1]! + 1;
      let y = x - k;
      while (x < n && y < m && same(x, y)) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = d;
        break;
      }
    }
    trace.push(v.slice(offset - d - 1, offset + d + 2));
  }
  if (found === -1) return matches;

  let x = n;
  let y = m;
  for (let d = found; d > 0; d--) {
    const previous = trace[d - 1]!;
    const at = (k: number) => previous[k + d]!;
    const k = x - y;
    const previousK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const previousX = at(previousK);
    const previousY = previousX - previousK;
    while (x > previousX && y > previousY) {
      x--;
      y--;
      matches[prefix + x] = prefix + y;
    }
    x = previousX;
    y = previousY;
  }
  while (x > 0 && y > 0) {
    x--;
    y--;
    matches[prefix + x] = prefix + y;
  }
  return matches;
}

/**
 * Puts the editor's changes into the file's own text: lines the user didn't touch keep the file's
 * formatting byte for byte (Obsidian links, `*` bullets, trailing spaces, escapes), and only the
 * edited stretches take the editor's Markdown. `normalized` is the file as the editor wrote it out
 * when it was loaded, `edited` what the editor holds now.
 */
export function applyEditsToSource(source: string, normalized: string, edited: string): string {
  if (edited === normalized) return source;
  const sourceText = source.replace(/\r\n?/g, "\n");
  const trailingNewline = sourceText.endsWith("\n");
  const merged = mergeDocText(
    normalized.replace(/\n+$/, ""),
    edited.replace(/\n+$/, ""),
    sourceText.replace(/\n+$/, ""),
    "ours",
  );
  return trailingNewline || sourceText.length === 0 ? `${merged}\n` : merged;
}

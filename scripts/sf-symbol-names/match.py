# Matches SF Pro's symbol glyphs to AppKit's named symbols by shape (40x40 ink-box bitmaps) plus
# ink size, and writes codepoint → names (canonical first by CoreGlyphs' symbol_order; identical
# shapes are aliases and all kept). Run by generate.sh: match.py <work dir> <output json>.
import json, re, sys, warnings

import numpy as np

warnings.filterwarnings("ignore")
WORK, OUT = sys.argv[1], sys.argv[2]
D = 40 * 40 + 2


def load(path):
    data = open(path, "rb").read()
    keys, vecs, sizes, i = [], [], [], 0
    while i < len(data):
        j = data.index(b"\n", i)
        keys.append(data[i:j].decode())
        vecs.append(np.frombuffer(data[j + 1 : j + 1 + D], dtype=np.uint8))
        sizes.append(np.frombuffer(data[j + 1 + D : j + 9 + D], dtype=np.float32))
        i = j + 9 + D
    return keys, np.array(vecs, dtype=np.float64) / 255, np.array(sizes, dtype=np.float64)


gk, gv, gs = load(WORK + "/glyphs.bin")
nk, nv, ns = load(WORK + "/names.bin")
g2, n2 = (gv**2).sum(1), (nv**2).sum(1)
matches = {}
for s in range(0, len(gk), 500):
    shape = (g2[s : s + 500, None] + n2[None, :] - 2 * gv[s : s + 500] @ nv.T) / D
    size = np.log(np.maximum(gs[s : s + 500, None, 0], 1) / np.maximum(ns[None, :, 0], 1)) ** 2 + np.log(
        np.maximum(gs[s : s + 500, None, 1], 1) / np.maximum(ns[None, :, 1], 1)
    ) ** 2
    total = shape + 0.05 * size
    for r in range(total.shape[0]):
        order = np.argsort(total[r])[:6]
        best = total[r, order[0]]
        if best > 0.02:
            continue  # no named symbol on this macOS draws this glyph
        matches[gk[s + r]] = [nk[x] for x in order if total[r, x] - best < 1e-6]

symbol_order = {n: i for i, n in enumerate(json.load(open(WORK + "/symbol_order.json")))}
localized = re.compile(
    r"\.(ar|he|hi|ja|ko|th|zh|zh\.traditional|bn|gu|kn|ml|mr|or|pa|ta|te|my|km|el|ru|tr|ro|sat|mni|si|ur|rtl)$"
)
table = {}
for cp, names in matches.items():
    names = [n for n in names if not localized.search(n)] or names
    table[cp] = "|".join(sorted(set(names), key=lambda n: (symbol_order.get(n, 10**6), len(n)))[:3])
table = dict(sorted(table.items(), key=lambda kv: int(kv[0], 16)))
json.dump(table, open(OUT, "w"), separators=(",", ":"), ensure_ascii=False)
print("wrote", len(table), "symbols")

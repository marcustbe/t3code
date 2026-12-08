#!/bin/bash
# Rebuilds apps/server/src/sfSymbols/sfSymbolNames.json on a Mac with SF Pro installed (Apple's
# developer font). Apple's fonts don't name their private-use symbol glyphs, so this renders every
# named symbol (AppKit) and every SF Pro symbol glyph, and matches them by shape and size.
# Needs Xcode's swiftc and python3 with numpy.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/../../apps/server/src/sfSymbols/sfSymbolNames.json"
WORK="$(mktemp -d)"
R=/System/Library/CoreServices/CoreGlyphs.bundle/Contents/Resources
plutil -convert json -o "$WORK/names.json" "$R/name_availability.plist"
plutil -convert json -o "$WORK/symbol_order.json" "$R/symbol_order.plist"
python3 -c "import json,sys;print('\n'.join(json.load(open(sys.argv[1]))['symbols']))" "$WORK/names.json" > "$WORK/names.txt"
swiftc -O "$HERE/render.swift" -o "$WORK/render"
"$WORK/render" glyphs "$WORK/glyphs.bin"
"$WORK/render" names "$WORK/names.txt" "$WORK/names.bin"
python3 "$HERE/match.py" "$WORK" "$OUT"
rm -rf "$WORK"

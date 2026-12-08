// Renders AppKit's named SF Symbols and SF Pro's private-use glyphs to small normalized bitmaps
// plus ink size in points, for match.py. Run by generate.sh.
import AppKit
import CoreText

let side = 40
var lastInk = (0.0, 0.0)
func normalize(_ draw: (CGContext) -> Void) -> [UInt8]? {
  let big = 160
  let cs = CGColorSpaceCreateDeviceGray()
  guard let ctx = CGContext(data: nil, width: big, height: big, bitsPerComponent: 8, bytesPerRow: big, space: cs, bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return nil }
  ctx.setFillColor(gray: 0, alpha: 1); ctx.fill(CGRect(x: 0, y: 0, width: big, height: big))
  draw(ctx)
  guard let data = ctx.data else { return nil }
  let p = data.bindMemory(to: UInt8.self, capacity: big * big)
  var minX = big, minY = big, maxX = -1, maxY = -1
  for y in 0..<big { for x in 0..<big where p[y * big + x] > 40 { minX = min(minX, x); maxX = max(maxX, x); minY = min(minY, y); maxY = max(maxY, y) } }
  if maxX < 0 { return nil }
  let w = maxX - minX + 1, h = maxY - minY + 1, s = max(w, h)
  var out = [UInt8](repeating: 0, count: side * side + 2)
  lastInk = (Double(w), Double(h))
  for oy in 0..<side { for ox in 0..<side {
    var acc = 0, n = 0
    let x0 = minX + ox * s / side - (s - w) / 2, x1 = minX + (ox + 1) * s / side - (s - w) / 2
    let y0 = minY + oy * s / side - (s - h) / 2, y1 = minY + (oy + 1) * s / side - (s - h) / 2
    for y in y0..<max(y1, y0 + 1) { for x in x0..<max(x1, x0 + 1) { n += 1; if x >= 0 && x < big && y >= 0 && y < big { acc += Int(p[y * big + x]) } } }
    out[oy * side + ox] = UInt8(acc / max(n, 1))
  } }
  out[side * side] = UInt8(min(255, w * 255 / s)); out[side * side + 1] = UInt8(min(255, h * 255 / s))
  return out
}

let mode = CommandLine.arguments[1]
if mode == "names" {
  let names = try! String(contentsOfFile: CommandLine.arguments[2], encoding: .utf8).split(separator: "\n").map(String.init)
  let cfg = NSImage.SymbolConfiguration(pointSize: 100, weight: .regular)
  var out = Data()
  for name in names {
    guard let img = NSImage(systemSymbolName: name, accessibilityDescription: nil)?.withSymbolConfiguration(cfg) else { continue }
    var rect = CGRect(origin: .zero, size: img.size)
    guard let cg = img.cgImage(forProposedRect: &rect, context: nil, hints: nil) else { continue }
    guard let v = normalize({ ctx in
      let sc = min(140 / CGFloat(cg.width), 140 / CGFloat(cg.height))
      let r = CGRect(x: 10, y: 10, width: CGFloat(cg.width) * sc, height: CGFloat(cg.height) * sc)
      ctx.clip(to: r, mask: cg); ctx.setFillColor(gray: 1, alpha: 1); ctx.fill(r); ctx.resetClip()
    }) else { continue }
    out.append(contentsOf: Array((name + "\n").utf8)); out.append(contentsOf: v)
    let sc0 = min(140 / CGFloat(cg.width), 140 / CGFloat(cg.height)) * CGFloat(cg.width) / img.size.width
    var sz = [Float(lastInk.0 / Double(sc0)), Float(lastInk.1 / Double(sc0))]; out.append(Data(bytes: &sz, count: 8))
  }
  FileManager.default.createFile(atPath: CommandLine.arguments[3], contents: out)
} else {
  let font = CTFontCreateWithName("SF Pro" as CFString, 100, nil)
  var out = Data()
  for cp in 0x100000...0x10FFFD {
    var chars: [UniChar] = Array(String(UnicodeScalar(cp)!).utf16)
    var glyphs = [CGGlyph](repeating: 0, count: chars.count)
    guard CTFontGetGlyphsForCharacters(font, &chars, &glyphs, chars.count), glyphs[0] != 0 else { continue }
    guard let path = CTFontCreatePathForGlyph(font, glyphs[0], nil) else { continue }
    let b = path.boundingBoxOfPath
    if b.isEmpty { continue }
    guard let v = normalize({ ctx in
      let sc = min(140 / b.width, 140 / b.height)
      ctx.translateBy(x: 10 - b.minX * sc, y: 10 - b.minY * sc); ctx.scaleBy(x: sc, y: sc)
      ctx.addPath(path); ctx.setFillColor(gray: 1, alpha: 1); ctx.fillPath()
    }) else { continue }
    out.append(contentsOf: Array((String(format: "%X", cp) + "\n").utf8)); out.append(contentsOf: v)
    var sz = [Float(b.width), Float(b.height)]; _ = lastInk; out.append(Data(bytes: &sz, count: 8))
  }
  FileManager.default.createFile(atPath: CommandLine.arguments[2], contents: out)
}

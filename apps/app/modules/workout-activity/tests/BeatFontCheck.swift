import CoreText
import Foundation

// The two fonts the moving figure is masked with (scripts/make-beat-fonts.py), asked of the
// system that will draw them: each registers under its name, every character is one em wide, and
// the digits are a full block or nothing, the two fonts in turn. Run on the macOS runner:
//   swiftc -o check tests/BeatFontCheck.swift && ./check ../../targets/workout-activity

let folder = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "."
var failures = 0
func check(_ ok: Bool, _ what: String) {
  print((ok ? "ok    " : "FAIL  ") + what)
  if !ok { failures += 1 }
}

for (name, blocks) in [("LyftrBeatA", "02468"), ("LyftrBeatB", "13579")] {
  let url = URL(fileURLWithPath: "\(folder)/\(name).ttf") as CFURL
  guard CTFontManagerRegisterFontsForURL(url, .process, nil) else {
    check(false, "\(name) registers")
    continue
  }
  let font = CTFontCreateWithName(name as CFString, 100, nil)
  check((CTFontCopyPostScriptName(font) as String) == name, "\(name) is found by its name")
  check(abs(CTFontGetAscent(font) + CTFontGetDescent(font) - 100) < 0.5, "\(name): a line is one em high")
  for character in "0123456789:" {
    var units = Array(String(character).utf16)
    var glyphs = [CGGlyph](repeating: 0, count: units.count)
    let found = CTFontGetGlyphsForCharacters(font, &units, &glyphs, units.count)
    var advance = CGSize.zero
    CTFontGetAdvancesForGlyphs(font, .horizontal, &glyphs, &advance, 1)
    let box = CTFontGetBoundingRectsForGlyphs(font, .horizontal, &glyphs, nil, 1)
    let block = box.width > 99 && box.height > 99
    check(found && abs(advance.width - 100) < 0.01 && block == blocks.contains(character),
          "\(name) '\(character)': one em wide, \(blocks.contains(character) ? "a block" : "nothing")")
  }
}
exit(failures == 0 ? 0 : 1)

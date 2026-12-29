#!/usr/bin/env python3
"""Writes the two small fonts the moving figure of the Live Activity is masked with.

A Live Activity cannot run an animation of its own, but the system redraws a timer text every
second by itself. Each font here has two shapes only: a full block and nothing. In LyftrBeatA
the even digits are the block and the odd ones nothing; LyftrBeatB is the other way round. A
clock drawn in one of them, cut down to its last digit, is therefore a square that is there for
one second and gone for the next, and the two fonts take turns. One pose of the figure is masked
with A, the other with B (WorkoutLiveActivity.swift, MovingFigure).

Every character is one em wide, so the last digit always fills the same square. The files are
written byte by byte, with the standard library only:

    python3 apps/app/scripts/make-beat-fonts.py apps/app/targets/workout-activity
"""
import struct
import sys

EM = 1000
ASCENT, DESCENT = 800, -200
BLANK, BLOCK = 1, 2  # glyph 0 is the font's "no such character", empty as well


def pad(data: bytes) -> bytes:
    return data + b"\0" * (-len(data) % 4)


def checksum(data: bytes) -> int:
    data = pad(data)
    return sum(struct.unpack(">%dI" % (len(data) // 4), data)) & 0xFFFFFFFF


def cmap(block_digits: str) -> bytes:
    # Printable ASCII: the digits named are the block, everything else is blank. One segment a
    # character keeps the table plain (format 4, no glyph array).
    codes = list(range(0x20, 0x7F))
    glyph = {c: (BLOCK if chr(c) in block_digits else BLANK) for c in codes}
    ends = codes + [0xFFFF]
    starts = codes + [0xFFFF]
    deltas = [(glyph[c] - c) & 0xFFFF for c in codes] + [1]
    count = len(ends)
    power = 1
    while power * 2 <= count:
        power *= 2
    sub = struct.pack(">HHHHHHH", 4, 16 + 8 * count, 0, count * 2, power * 2, power.bit_length() - 1, (count - power) * 2)
    sub += struct.pack(">%dH" % count, *ends) + struct.pack(">H", 0)
    sub += struct.pack(">%dH" % count, *starts)
    sub += struct.pack(">%dH" % count, *deltas)
    sub += struct.pack(">%dH" % count, *([0] * count))
    # Unicode and Windows records, both pointing at the one subtable.
    return struct.pack(">HH", 0, 2) + struct.pack(">HHI", 0, 3, 20) + struct.pack(">HHI", 3, 1, 20) + sub


def name(family: str, postscript: str) -> bytes:
    strings = {1: family, 2: "Regular", 3: postscript + " 1.0", 4: family, 5: "Version 1.0", 6: postscript}
    records, storage = b"", b""
    for name_id, text in sorted(strings.items()):
        raw = text.encode("utf-16-be")
        records += struct.pack(">HHHHHH", 3, 1, 0x409, name_id, len(raw), len(storage))
        storage += raw
    return struct.pack(">HHH", 0, len(strings), 6 + 12 * len(strings)) + records + storage


def font(family: str, postscript: str, block_digits: str) -> bytes:
    # The block: one contour of four corners, clockwise, exactly one em wide and one line high.
    xs, ys = [0, 0, EM, 0], [DESCENT, ASCENT - DESCENT, 0, DESCENT - ASCENT]  # as steps from the point before
    block = struct.pack(">hhhhh", 1, 0, DESCENT, EM, ASCENT) + struct.pack(">HH", 3, 0) + bytes([1, 1, 1, 1])
    block += struct.pack(">4h", *xs) + struct.pack(">4h", *ys)
    assert len(block) % 2 == 0
    tables = {
        b"head": struct.pack(">IIIIHHqqhhhhHHhhh", 0x00010000, 0x00010000, 0, 0x5F0F3CF5, 0x000B, EM, 0, 0,
                             0, DESCENT, EM, ASCENT, 0, 8, 2, 0, 0),
        b"hhea": struct.pack(">IhhhHhhhhhhhhhhhH", 0x00010000, ASCENT, DESCENT, 0, EM, 0, 0, EM, 1, 0, 0, 0, 0, 0, 0, 0, 3),
        b"maxp": struct.pack(">IHHHHHHHHHHHHHH", 0x00010000, 3, 4, 1, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0),
        b"OS/2": struct.pack(">HhHHH10hh10s4I4sHHHhhhHHIIhhHHH", 3, EM, 400, 5, 0, *([0] * 10), 0, bytes(10), 1, 0, 0, 0,
                             b"LYFT", 0x0040, 0x20, 0x7E, ASCENT, DESCENT, 0, ASCENT, -DESCENT, 1, 0, 0, ASCENT, 0, 0x20, 0),
        b"hmtx": struct.pack(">HhHhHh", EM, 0, EM, 0, EM, 0),
        b"cmap": cmap(block_digits),
        b"loca": struct.pack(">4H", 0, 0, 0, len(block) // 2),
        b"glyf": block,
        b"name": name(family, postscript),
        b"post": struct.pack(">IIhhIIIII", 0x00030000, 0, -100, 50, 1, 0, 0, 0, 0),
    }
    tags = sorted(tables)
    count = len(tags)
    power = 1
    while power * 2 <= count:
        power *= 2
    header = struct.pack(">IHHHH", 0x00010000, count, power * 16, power.bit_length() - 1, count * 16 - power * 16)
    offset = len(header) + 16 * count
    directory, body = b"", b""
    for tag in tags:
        data = tables[tag]
        directory += struct.pack(">4sIII", tag, checksum(data), offset + len(body), len(data))
        body += pad(data)
    whole = bytearray(header + directory + body)
    at = whole.index(tables[b"head"][:8]) + 8
    struct.pack_into(">I", whole, at, (0xB1B0AFBA - checksum(bytes(whole))) & 0xFFFFFFFF)
    return bytes(whole)


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else "."
    for letter, digits in (("A", "02468"), ("B", "13579")):
        path = "%s/LyftrBeat%s.ttf" % (out, letter)
        with open(path, "wb") as f:
            f.write(font("Lyftr Beat " + letter, "LyftrBeat" + letter, digits))
        print("wrote", path)

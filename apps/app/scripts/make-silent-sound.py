#!/usr/bin/env python3
"""Writes the sound a vibration-only alert plays: one and a half seconds of silence.

  python3 apps/app/scripts/make-silent-sound.py

Outside the app iOS vibrates the phone only as part of a notification's sound, so an alert that
should buzz without a noise names a sound file that holds none. Linear PCM in a WAV container is
one of the formats a notification sound may have. 8 kHz, 16 bit, mono: 24 kB.
"""
from pathlib import Path
import struct

OUT = Path(__file__).resolve().parent.parent / 'modules' / 'workout-activity' / 'ios' / 'lyftr-rest-silent.wav'
RATE, BITS, CHANNELS, SECONDS = 8000, 16, 1, 1.5


def main():
    frames = int(RATE * SECONDS)
    data = b'\x00' * (frames * CHANNELS * BITS // 8)
    block = CHANNELS * BITS // 8
    header = (b'RIFF' + struct.pack('<I', 36 + len(data)) + b'WAVE'
              + b'fmt ' + struct.pack('<IHHIIHH', 16, 1, CHANNELS, RATE, RATE * block, block, BITS)
              + b'data' + struct.pack('<I', len(data)))
    OUT.write_bytes(header + data)
    print(f'{OUT.name}: {len(header) + len(data)} bytes, {SECONDS} s')


if __name__ == '__main__':
    main()

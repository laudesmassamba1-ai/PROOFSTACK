"""The sound of the film, made from nothing but sine waves and noise: no sample, no licence.

Every event is a frame of Film.tsx (30 a second). 120 beats a minute: one beat is 15 frames.
Usage: python3 sound.py out/film.wav
"""
import sys
import wave

import numpy as np

RATE = 48000
FPS = 30
LENGTH = 2806
rng = np.random.default_rng(7)
mix = np.zeros((int(RATE * LENGTH / FPS) + RATE, 2))


def put(frame, sound, gain=1.0, pan=0.0):
    start = int(frame / FPS * RATE)
    end = min(len(mix), start + len(sound))
    sound = sound[: end - start] * gain
    mix[start:end, 0] += sound * np.sqrt((1 - pan) / 2)
    mix[start:end, 1] += sound * np.sqrt((1 + pan) / 2)


def clock(seconds):
    return np.arange(int(RATE * seconds)) / RATE


def soft(noise, width):
    return np.convolve(noise, np.hanning(width) / np.hanning(width).sum(), "same")


def drum(low=46, seconds=0.5, snap=90):
    t = clock(seconds)
    phase = 2 * np.pi * np.cumsum(low + snap * np.exp(-t * 34)) / RATE
    return np.sin(phase) * np.exp(-t * 8) * np.minimum(1, t * 900)


def tick(pitch=2100, seconds=0.05):
    t = clock(seconds)
    return (np.sin(2 * np.pi * pitch * t) * 0.5 + soft(rng.standard_normal(len(t)), 6)) * np.exp(-t * 110)


def wood(pitch=420):
    t = clock(0.16)
    return (np.sin(2 * np.pi * pitch * t) + 0.4 * np.sin(2 * np.pi * pitch * 2.76 * t)) * np.exp(-t * 34)


def sweep(seconds, rising=True):
    t = clock(seconds)
    air = soft(rng.standard_normal(len(t)), 24)
    shape = (t / seconds) ** 2.4 if rising else np.exp(-t * 5 / seconds) * np.minimum(1, t * 60)
    return air * shape * 4


def chord(notes, seconds, attack=0.02, decay=1.4):
    t = clock(seconds)
    out = sum(np.sin(2 * np.pi * n * t) + 0.25 * np.sin(4 * np.pi * n * t) for n in notes)
    return out / len(notes) * np.minimum(1, t / attack) * np.exp(-t * decay)


# The doubt: almost nothing, so that the full stop is heard falling.
put(8, chord([110, 164.8], 2.2), 0.22)
put(60, chord([98, 146.8], 2.0), 0.22)
for frame, gain in ((78, 0.5), (86, 0.26), (93, 0.13)):
    put(frame, wood(300), gain)
put(108, sweep(1.05), 0.2)
put(139, drum(38, 1.1, 120), 0.95)
put(139, chord([55, 110, 164.8], 2.4, decay=1.1), 0.4)

# Three customers. One low note each, a step higher, and a held breath before the question.
PEOPLE, VISIT, MODULES, SCENE = 172, 461, 973, 165
SHAPES, REPORT, ASK, TERMINAL, NAME = 1798, 1934, 2172, 2372, 2572
for i, root in enumerate((55, 61.7, 65.4, 73.4)):
    put(PEOPLE + 4 + i * 72, drum(40, 0.8, 60), 0.5)
    put(PEOPLE + 4 + i * 72, chord([root * 2, root * 3, root * 4], 2.2, 0.03, 1.0), 0.26)
    put(PEOPLE + 56 + i * 72, sweep(0.35), 0.06)

# The pulse: it starts with the browser and grows a voice with each module.
for i in range(15):
    put(VISIT + 24 + i * 2.3, tick(1500 + 260 * rng.random()), 0.16, 0.2 * rng.random() - 0.1)
put(VISIT + 68, wood(760), 0.4)
put(VISIT + 74, sweep(0.5, False), 0.16)
ROOTS = [55, 55, 65.4, 49]
LEAD = [4, 6, 8, 6, 5, 6, 8, 9]
for beat, frame in enumerate(range(VISIT + 79, SHAPES + 100, 15)):
    verse = max(0, (frame - MODULES) // SCENE + 1)
    put(frame, drum(), 0.42 if beat % 2 == 0 else 0.2)
    put(frame + 7.5, tick(5200, 0.03), 0.07, 0.3)
    root = ROOTS[(beat // 8) % 4]
    put(frame, chord([root, root * 2], 0.42, decay=6), 0.24)
    if beat % 2 == 1:
        put(frame, chord([root * (6 if beat % 4 == 1 else 8)], 0.5, decay=7), 0.09, -0.3)
    if verse >= 1:
        put(frame + 3.75, tick(7000, 0.02), 0.04, -0.4)
        put(frame, chord([root * LEAD[beat % 8]], 0.6, decay=5), 0.07, 0.35)
    if verse >= 3:
        put(frame + 7.5, chord([root * LEAD[(beat + 3) % 8] * 2], 0.4, decay=8), 0.045, -0.35)
    if verse >= 4 and beat % 4 == 2:
        put(frame, soft(rng.standard_normal(9600), 3) * np.exp(-clock(0.2) * 26), 0.16)
for i in range(8):
    put(VISIT + 198 + i * 9, wood(900), 0.15, -0.4 + i * 0.1)
for i in range(24):
    put(VISIT + 272 + i * 2.2, tick(1700 + 300 * rng.random()), 0.1)
put(VISIT + 372, wood(760), 0.36)
put(VISIT + 414, sweep(0.5, False), 0.14)
put(VISIT + 450, chord([116.5, 123.5], 0.9, decay=3), 0.26)

# Each module: the sheet arrives, the gesture, the result.
for i in range(5):
    at = MODULES + i * SCENE
    put(at, sweep(0.6, False), 0.13, 0.4)
    put(at + 26, drum(44, 0.5, 70), 0.4)
    if i in (1, 2):
        put(at + (62 if i == 1 else 58), wood(760), 0.36)
    if i == 3:
        put(at + 120, chord([116.5, 123.5], 1.0, decay=3), 0.26)
    else:
        for k, pitch in enumerate((440, 659.3)):
            put(at + 120 + k * 3, chord([pitch], 1.1, decay=4), 0.13)
for i in range(19):
    put(MODULES + 40 + i * 2.8, tick(1700 + 300 * rng.random()), 0.1)

# The five shapes land, then drop.
for i, pitch in enumerate((220, 261.6, 293.7, 329.6, 440)):
    put(SHAPES + 30 + i * 5, wood(pitch), 0.34, -0.6 + i * 0.3)
    put(SHAPES + 92 + i * 3, sweep(0.4, False), 0.05)

# The verdict, the fix, the new result. The pulse has stopped: one listens.
put(REPORT, sweep(0.7, False), 0.14)
put(REPORT + 30, chord([110, 116.5], 1.8), 0.24)
put(REPORT + 138, wood(760), 0.42)
for i, pitch in enumerate((440, 554.4, 659.3)):
    put(REPORT + 160 + i * 3, chord([pitch, pitch / 2], 1.8, decay=2.4), 0.17)

# The assistant, then the terminal: the pulse returns, lighter.
for i in range(18):
    put(ASK + 26 + i * 2.4, tick(1600 + 260 * rng.random()), 0.1)
put(ASK + 104, chord([110, 164.8, 220], 3.2, 0.2, 0.7), 0.2)
for beat, frame in enumerate(range(ASK + 78, NAME - 20, 15)):
    root = (55, 65.4)[(beat // 8) % 2]
    put(frame, drum(), 0.34 if beat % 2 == 0 else 0.16)
    put(frame + 7.5, tick(5200, 0.03), 0.06, 0.3)
    put(frame, chord([root, root * 2], 0.42, decay=6), 0.2)
    put(frame, chord([root * LEAD[beat % 8]], 0.6, decay=5), 0.06, 0.35)
for i in range(38):
    put(TERMINAL + 32 + i * 1.3, tick(1500 + 300 * rng.random()), 0.09)
for i, pitch in enumerate((329.6, 370, 415.3, 493.9, 554.4)):
    put(TERMINAL + 96 + i * 7, chord([pitch], 0.9, decay=5), 0.13)
put(NAME - 30, sweep(1.1), 0.24)

# The name: each letter has a weight, then the pointer strikes.
for i in range(9):
    put(NAME + 32 + i * 2, wood(196 * 2 ** (i / 12)), 0.22, -0.6 + i * 0.15)
put(NAME + 52, sweep(0.4), 0.2)
put(NAME + 64, drum(34, 1.6, 150), 1.0)
put(NAME + 64, chord([55, 110, 164.8, 220, 277.2], 6.0, 0.005, 0.55), 0.6)

mix = mix[: int(RATE * LENGTH / FPS)]
fade = int(RATE * 0.8)
mix[-fade:] *= np.linspace(1, 0, fade)[:, None]
mix = np.tanh(mix / np.abs(mix).max() * 1.5) * 0.82
with wave.open(sys.argv[1], "wb") as out:
    out.setnchannels(2)
    out.setsampwidth(2)
    out.setframerate(RATE)
    out.writeframes((mix * 32767).astype("<i2").tobytes())

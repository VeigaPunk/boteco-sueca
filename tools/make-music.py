#!/usr/bin/env python3
"""Synthesizes the two bossa pieces (plucked guitar, bass, brushed percussion, a whistled tune) and encodes them.
Usage: python3 tools/make-music.py   (needs numpy and ffmpeg; writes assets-src/music/*.ogg)"""
import subprocess, sys
from pathlib import Path
import numpy as np
SR = 44100
OUT = Path(__file__).resolve().parent.parent / 'assets-src' / 'music'
hz = lambda m: 440.0 * 2 ** ((m - 69) / 12)

def string(m, dur, bright, rng):
    """Karplus-Strong, one vectorized period at a time."""
    p = SR / hz(m); n = int(p); reps = int(dur * SR / n) + 2
    x = rng.uniform(-1, 1, n)
    k = np.ones(max(1, int(n * (0.11 - 0.06 * bright)))); x = np.convolve(np.r_[x, x], k / k.size, 'same')[n // 2:n // 2 + n]
    x -= x.mean(); x /= np.abs(x).max() + 1e-9
    out = np.empty(reps * n)
    for i in range(reps):
        out[i * n:(i + 1) * n] = x
        x = 0.9965 * (0.5 * x + 0.5 * np.roll(x, 1)) if i % 2 == 0 or bright > .5 else 0.9985 * x
    # Resample to the exact pitch.
    t = np.arange(int(dur * SR)) * (n / p)
    y = np.interp(t, np.arange(out.size), out)
    return y * np.minimum(1, (dur * SR - np.arange(y.size)) / 1500)

def piece(name, bpm, bars, chords, tune, seed):
    rng = np.random.default_rng(seed); six = 60 / bpm / 4; bar = 16 * six
    total = int(bars * bar * SR); L = np.zeros(total); R = np.zeros(total)
    def put(sig, t, g, pan):
        i = int(t * SR) % total; idx = (i + np.arange(sig.size)) % total  # wraps, so the loop has no seam
        np.add.at(L, idx, sig * g * np.cos((pan + 1) * np.pi / 4)); np.add.at(R, idx, sig * g * np.sin((pan + 1) * np.pi / 4))
    cache = {}
    def s(m, d, b):
        if (m, d, b) not in cache: cache[m, d, b] = string(m, d, b, rng)
        return cache[m, d, b]
    noise = rng.normal(0, 1, SR)
    hi = np.diff(noise, prepend=0); hi = np.diff(hi, prepend=0); hi /= np.abs(hi).max()
    shaker = hi[:int(.05 * SR)] * np.hanning(int(.05 * SR))
    tt = np.arange(int(.35 * SR)) / SR
    surdo = np.sin(2 * np.pi * (62 * tt + 6 * (1 - np.exp(-tt * 30)))) * np.exp(-tt * 9)
    tk = np.arange(int(.05 * SR)) / SR; rim = np.sin(2 * np.pi * 1700 * tk) * np.exp(-tk * 110) + .5 * hi[:tk.size] * np.exp(-tk * 160)
    hum = lambda: rng.normal(0, .004)
    for b in range(bars):
        bass, notes = chords[b % len(chords)]; t0 = b * bar
        for st, m, d in ((0, bass, .55), (6, bass + 7, .3), (8, bass + 7, .55), (14, bass, .3)):
            put(s(m, d + .3, .1), t0 + st * six + hum(), .5 if st % 8 == 0 else .3, 0)
        for st in ((0, 3, 6, 10, 13) if b % 2 == 0 else (2, 5, 8, 11, 14)):
            for k, m in enumerate(notes):
                put(s(m, .75, .4), t0 + st * six + k * .006 + hum(), .17, -.35)
        for st in range(16): put(shaker, t0 + st * six + hum() / 2, (.11 if st % 4 == 2 else .055), .45)
        for st in ((0, 3, 6, 10, 13) if b % 2 == 0 else (2, 4, 8, 11, 14)): put(rim, t0 + st * six, .07, .25)
        put(surdo, t0 + 8 * six, .3, 0); put(surdo, t0, .15, 0)
    # The tune: a soft whistle-flute with a little vibrato.
    for b, st, m, ln in tune:
        d = ln * six; t = np.arange(int((d + .12) * SR)) / SR
        vib = .006 * np.sin(2 * np.pi * 5.2 * t) * np.clip((t - .15) * 5, 0, 1)
        ph = 2 * np.pi * np.cumsum(hz(m) * (1 + vib)) / SR
        e = np.minimum(1, t / .035) * np.clip((d + .12 - t) / .12, 0, 1)
        y = (np.sin(ph) + .22 * np.sin(2 * ph) + .06 * np.sin(3 * ph) + .02 * noise[np.arange(t.size) % SR]) * e
        put(y, b * bar + st * six, .105, .12); put(y, b * bar + st * six + 3 * six, .028, -.5)
    mix = np.stack([L, R], 1)
    for d, g in ((.031, .22), (.047, .16), (.073, .11), (.101, .07)):  # a small room
        mix += g * np.roll(mix[:, ::-1], int(d * SR), 0)
    mix = np.tanh(mix / np.abs(mix).max() * 1.5) * .72
    f = OUT / f'{name}.ogg'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'libvorbis', '-q:a', '3', str(f)],
                   input=(mix * 32767).astype('<i2').tobytes(), check=True)
    print(f, round(total / SR, 1), 's, rms', round(float(np.sqrt((mix ** 2).mean())), 3))

# Chords as (bass, guitar notes); all sevenths and ninths, in G and in D minor.
G = [(43, (59, 62, 66)), (43, (59, 64, 66)), (45, (55, 60, 64)), (38, (54, 60, 64)), (47, (57, 62, 66)), (40, (56, 62, 67)), (45, (55, 60, 64)), (38, (54, 60, 63))]
D = [(38, (53, 57, 60)), (38, (53, 59, 60)), (43, (53, 58, 62)), (36, (52, 58, 62)), (41, (52, 57, 60)), (46, (53, 57, 62)), (40, (50, 55, 58)), (45, (49, 55, 60))]
A1 = [(0, 2, 74, 4), (0, 7, 71, 3), (0, 11, 69, 5), (1, 3, 71, 9), (2, 2, 72, 4), (2, 7, 71, 3), (2, 11, 67, 5), (3, 3, 69, 10), (4, 2, 74, 3), (4, 6, 73, 3), (4, 10, 71, 6), (5, 3, 68, 4), (5, 8, 71, 6), (6, 2, 72, 6), (6, 9, 67, 5), (7, 1, 66, 5), (7, 8, 63, 6)]
B1 = [(0, 0, 69, 6), (0, 8, 72, 4), (0, 13, 74, 6), (1, 6, 71, 8), (2, 2, 70, 6), (2, 10, 74, 5), (3, 2, 72, 3), (3, 6, 70, 3), (3, 10, 67, 5), (4, 0, 69, 7), (4, 9, 72, 6), (5, 2, 74, 9), (6, 1, 70, 5), (6, 8, 67, 6), (7, 1, 69, 4), (7, 6, 73, 8)]
OUT.mkdir(parents=True, exist_ok=True)
def song(a):  # tune, a chorus with the tune sitting out half of it, then the tune an octave of silence apart
    return a + [(b + 8, s, m, l) for b, s, m, l in a if b in (2, 3, 6, 7)] + [(b + 16, s, m + (12 if m < 68 else 0), l) for b, s, m, l in a]
piece('mesa-de-canto', 120, 24, G, song(A1), 3)
piece('saideira', 120, 24, D, song(B1), 9)

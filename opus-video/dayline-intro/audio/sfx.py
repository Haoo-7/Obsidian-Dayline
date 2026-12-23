"""Synthesise the film's sound effects from audio/timeline.json (written by audio/cues.js).

Soft, short, lo-fi-friendly sounds sized to sit under Warm Resolve; pitched ones are given note names.
Each event is peak-normalised, then placed at its own level (db, peak dBFS). Output: stereo 48 kHz WAV.
Usage: python audio/sfx.py audio/timeline.json audio/sfx.wav
"""
import json
import sys
import wave

import numpy as np

SR = 48000
NOTES = {n: i for i, n in enumerate("C C# D D# E F F# G G# A A# B".split())}
DEFAULT_DB = {"click": -15, "key": -19, "tap": -16, "pop": -15, "pluck": -14, "chime": -14,
              "whoosh": -21, "swish": -23, "drop": -17, "flip": -16, "riser": -24, "tick": -19}


def hz(note):
    name, octave = note[:-1], int(note[-1])
    return 440.0 * 2 ** ((NOTES[name] + 12 * (octave + 1) - 69) / 12)


def t_axis(length):
    return np.arange(int(length * SR)) / SR


def env(length, attack, decay):
    x = t_axis(length)
    return np.minimum(1.0, x / max(attack, 1e-4)) * np.exp(-x / decay)


def noise(length, seed):
    return np.random.default_rng(seed).standard_normal(int(length * SR))


def band(sig, lo, hi):
    """Soft-edged band-pass in the frequency domain (fine for clips under a few seconds)."""
    spec = np.fft.rfft(sig)
    f = np.fft.rfftfreq(len(sig), 1 / SR)
    mask = 1 / (1 + (lo / np.maximum(f, 1)) ** 4) / (1 + (f / hi) ** 4)
    return np.fft.irfft(spec * mask, len(sig))


def glide(f0, f1, length):
    f = np.geomspace(f0, f1, int(length * SR))
    return np.sin(2 * np.pi * np.cumsum(f) / SR)


def click(ev):
    n = band(noise(0.05, 11), 1500, 7000) * env(0.05, 0.0005, 0.004)
    return n * 0.7 + np.sin(2 * np.pi * 1700 * t_axis(0.05)) * env(0.05, 0.0005, 0.006) * 0.5 \
        + np.sin(2 * np.pi * 140 * t_axis(0.05)) * env(0.05, 0.001, 0.012) * 0.4


def key(ev):
    seed = 20 + ev.get("seed", 0)
    lo = 2000 + 300 * ev.get("seed", 0)
    return band(noise(0.04, seed), lo, 9000) * env(0.04, 0.0003, 0.005) \
        + np.sin(2 * np.pi * 320 * t_axis(0.04)) * env(0.04, 0.001, 0.008) * 0.25


def tap(ev):
    return glide(1050, 820, 0.09) * env(0.09, 0.001, 0.025) + band(noise(0.09, 31), 800, 4000) * env(0.09, 0.0005, 0.006) * 0.3


def pop(ev):
    f = hz(ev.get("note", "A5"))
    return glide(f * 0.82, f, 0.16) * env(0.16, 0.002, 0.045) + np.sin(2 * np.pi * 2 * f * t_axis(0.16)) * env(0.16, 0.002, 0.02) * 0.2


def pluck(ev):
    f, x = hz(ev.get("note", "A5")), t_axis(0.9)
    s = sum(np.sin(2 * np.pi * k * f * x) * a * np.exp(-x / d) for k, a, d in [(1, 1, 0.35), (2, 0.35, 0.14), (3, 0.12, 0.07), (4, 0.05, 0.04)])
    return s * np.minimum(1, x / 0.002) + band(noise(0.9, 41), 2000, 8000) * env(0.9, 0.0005, 0.004) * 0.15


def chime(ev):
    x = t_axis(3.0)
    s = sum(np.sin(2 * np.pi * hz(n) * x) * np.exp(-x / 1.1) for n in ev.get("notes", ["D5", "A5", "D6"]))
    s += np.sin(2 * np.pi * hz("D6") * 2.76 * x) * np.exp(-x / 0.25) * 0.25       # bell partial
    s += glide(110, 55, 3.0) * env(3.0, 0.004, 0.22) * 0.9                          # soft low bloom
    return s * np.minimum(1, x / 0.004)


def whoosh(ev):
    length = ev.get("len", 1.0)
    x = t_axis(length) / length
    shape = np.sin(np.pi * x) ** 2 * (0.6 + 0.4 * x)
    return band(noise(length, 51), 250, 2600) * shape


def swish(ev):
    length = ev.get("len", 0.45)
    x = t_axis(length) / length
    shape = (x ** 1.5 * (1 - x) ** 0.6) if ev.get("dir") == "open" else (x ** 0.4 * (1 - x) ** 1.6)
    return band(noise(length, 61 if ev.get("dir") == "open" else 62), 700, 6000) * shape


def drop(ev):
    return glide(240, 150, 0.22) * env(0.22, 0.002, 0.05) + band(noise(0.22, 71), 1500, 6000) * env(0.22, 0.0005, 0.008) * 0.35


def flip(ev):
    a = band(noise(0.25, 81), 1200, 7000) * env(0.25, 0.0008, 0.018)
    b = np.zeros_like(a)
    k = int(0.09 * SR)
    b[k:] = band(noise(0.25, 82), 900, 5000)[: len(b) - k] * env(0.25 - 0.09, 0.0008, 0.03)[: len(b) - k]
    return a * 0.8 + b + np.sin(2 * np.pi * 180 * t_axis(0.25)) * env(0.25, 0.002, 0.05) * 0.4


def riser(ev):
    length = ev.get("len", 1.2)
    x = t_axis(length) / length
    return (band(noise(length, 91), 400, 5000) * 0.7 + glide(300, 900, length) * 0.3) * x ** 2.5


def tick(ev):
    return np.sin(2 * np.pi * 2200 * t_axis(0.05)) * env(0.05, 0.0005, 0.01)


SOUNDS = dict(click=click, key=key, tap=tap, pop=pop, pluck=pluck, chime=chime, whoosh=whoosh,
              swish=swish, drop=drop, flip=flip, riser=riser, tick=tick)
# Per-sound trim (dB), set by measuring each effect against the music around it (qa/review_log.md, round 4):
# short UI sounds should land about 3–8 dB under the local music RMS so they read without poking out.
TRIM = {"click": 9, "key": 13, "tap": 6, "pop": 6, "tick": 8, "whoosh": 6, "swish": 7, "riser": 8,
        "pluck": 1, "chime": 2, "flip": 3, "drop": 0}


def main():
    spec = json.load(open(sys.argv[1]))
    out = np.zeros((int((spec["duration"] + 3) * SR), 2))
    for ev in spec["events"]:
        s = SOUNDS[ev["sound"]](ev)
        level = ev.get("db", DEFAULT_DB[ev["sound"]]) + TRIM[ev["sound"]]
        s = s / (np.abs(s).max() or 1) * 10 ** (level / 20)
        i = int(round(ev["t"] * SR))
        if ev.get("pan") == "lr":                       # sweep left → right with constant power
            p = np.linspace(0.15, 0.85, len(s)) * np.pi / 2
            left, right = s * np.cos(p) * 1.4, s * np.sin(p) * 1.4
        else:
            left = right = s
        n = min(len(s), len(out) - i)
        out[i:i + n, 0] += left[:n]
        out[i:i + n, 1] += right[:n]
    out = out[: int(spec["duration"] * SR)]
    peak = np.abs(out).max()
    with wave.open(sys.argv[2], "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(out, -1, 1) * 32767).astype(np.int16).tobytes())
    print(f"{sys.argv[2]}: {len(spec['events'])} events, {spec['duration']}s, peak {20 * np.log10(peak):.1f} dBFS")


if __name__ == "__main__":
    main()

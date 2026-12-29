"""Per-bar energy profile of the music, to find where drums enter, where it lifts and where it ends.

Prints one row per bar: start time, overall RMS (dB), low band (<150 Hz, kick/bass), high band (>4 kHz, hats).
Usage: python bars.py audio/music.wav source/beats.json
"""
import json
import sys
import wave

import numpy as np

wav_path, beats_path = sys.argv[1], sys.argv[2]
with wave.open(wav_path) as w:
    sr = w.getframerate()
    raw = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).reshape(-1, w.getnchannels())
x = raw.mean(axis=1) / 32768.0
downs = json.load(open(beats_path))["downbeats"]
edges = [0.0] + downs + [len(x) / sr]

def db(v):
    return 20 * np.log10(max(v, 1e-9))

print(" bar  start   rms   low  high")
for i in range(len(edges) - 1):
    a, b = int(edges[i] * sr), int(edges[i + 1] * sr)
    seg = x[a:b]
    if len(seg) < 2048:
        continue
    spec = np.abs(np.fft.rfft(seg * np.hanning(len(seg))))
    freqs = np.fft.rfftfreq(len(seg), 1 / sr)
    total = np.sum(spec ** 2) + 1e-12
    low = np.sum(spec[freqs < 150] ** 2) / total
    high = np.sum(spec[freqs > 4000] ** 2) / total
    rms = np.sqrt(np.mean(seg ** 2))
    print(f"{i:4d} {edges[i]:6.2f} {db(rms):6.1f} {low * 100:5.1f} {high * 100:5.1f}")

// Music sync: the film is laid out on a 96 BPM grid (2.5 s bars, "film time" τ); the music,
// Warm Resolve, runs at 93.7 BPM. Anchors pin film moments to the track; between anchors film bars
// map onto music bars at a constant speed, and the speed eases across each anchor over 1 s.
// Downbeats are from source/beats.json (audio_tools.py beats).
(function () {
  const ANCHORS = [
    [0, 0],
    [15.0, 15.88],    // shot 2 starts as the full band comes in (D6)
    [50.0, 51.84],    // 14 film bars ↔ 14 music bars; search collapses on the last full bar (D20)
    [57.5, 56.95],    // 3 film bars ↔ 2 music bars: the single-result hold rides the breakdown (D22)
    [75.0, 74.86],    // 7 ↔ 7: the logo locks on the bar where the last chord starts to ring (D29)
    [80.0, 79.97],    // 2 ↔ 2, then the end card holds while the tail fades out
  ];
  const END_T = 82.0;
  const slope = ANCHORS.slice(1).map((b, i) => (b[1] - ANCHORS[i][1]) / (b[0] - ANCHORS[i][0]));
  const slopeAt = (tau) => {
    const i = ANCHORS.findIndex((a, j) => j > 0 && tau < a[0]);
    return slope[i < 0 ? slope.length - 1 : i - 1];
  };
  const smooth = (k) => k * k * (3 - 2 * k);
  // dT/dτ, eased linearly-in-smoothstep across each interior anchor (±0.5 s keeps every anchor's area).
  function speed(tau) {
    let s = slopeAt(tau);
    for (let j = 1; j < ANCHORS.length - 1; j++) {
      const a = ANCHORS[j][0];
      if (tau > a - 0.5 && tau < a + 0.5) {
        const k = smooth((tau - (a - 0.5)) / 1.0);
        return slope[j - 1] + (slope[j] - slope[j - 1]) * k;
      }
    }
    return s;
  }
  // Integrate once at load: T(τ) on a 1 ms grid, then invert by binary search.
  const STEP = 0.001, N = Math.ceil(83 / STEP);
  const T = new Float64Array(N + 1);
  for (let i = 1; i <= N; i++) T[i] = T[i - 1] + speed((i - 0.5) * STEP) * STEP;
  function tauOf(t) {
    if (t <= 0) return t;
    let lo = 0, hi = N;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (T[mid] <= t) lo = mid; else hi = mid; }
    return (lo + (t - T[lo]) / (T[hi] - T[lo])) * STEP;
  }
  const tOf = (tau) => { const x = tau / STEP, i = Math.min(N - 1, Math.max(0, Math.floor(x))); return T[i] + (T[i + 1] - T[i]) * (x - i); };
  window.Sync = { ANCHORS, END_T, tauOf, tOf };
})();

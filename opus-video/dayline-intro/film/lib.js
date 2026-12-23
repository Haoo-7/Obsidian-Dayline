// Shared helpers for the film. Every value on screen is a pure function of t.
(function () {
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const smoothstep = (a, b, v) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };
  const easeInOutCubic = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  const easeOutCubic = (k) => 1 - Math.pow(1 - k, 3);
  const easeInCubic = (k) => k * k * k;
  function spring(x, w = 16, z = 0.72) {
    if (x <= 0) return 0;
    const wd = w * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * x) * (Math.cos(wd * x) + (z * w / wd) * Math.sin(wd * x));
  }
  // 0 → 1 at tIn, back to 0 at tOut, both on springs.
  const pulse = (t, tIn, tOut, w = 15, z = 0.75) => spring(t - tIn, w, z) - spring(t - tOut, w, z);

  // Camera: keys blend in over their own windows, so motion overlaps and never stalls.
  // key = { F: world focus, A: where F lands on screen, S: scale, win: [t0, t1, ease] }
  function camera(keys, t) {
    const F = [...keys[0].F], A = [...keys[0].A];
    let logS = Math.log(keys[0].S);
    for (let i = 1; i < keys.length; i++) {
      const p = keys[i - 1], k = keys[i], [a, b, ease] = k.win;
      const e = (ease || easeInOutCubic)(clamp((t - a) / (b - a)));
      for (const j of [0, 1]) { F[j] += e * (k.F[j] - p.F[j]); A[j] += e * (k.A[j] - p.A[j]); }
      logS += e * (Math.log(k.S) - Math.log(p.S));
    }
    const s = Math.exp(logS);
    return { s, tx: A[0] - F[0] * s, ty: A[1] - F[1] * s, at: (x, y) => [A[0] + (x - F[0]) * s, A[1] + (y - F[1]) * s] };
  }
  const applyCam = (el, cam) => { el.style.transform = `translate(${cam.tx}px, ${cam.ty}px) scale(${cam.s})`; };

  // Captions: left-aligned blocks that rise line by line on a heavy spring and slide out left.
  // spec = { in, out, tag?, lines: [...], size?, sub?, mark? }
  function buildCaptions(host, specs, markSvg) {
    return specs.map((spec) => {
      const box = document.createElement('div');
      box.className = 'cap';
      const parts = [];
      const add = (cls, html) => { const n = document.createElement('div'); n.className = cls; n.innerHTML = html; box.appendChild(n); parts.push(n); return n; };
      if (spec.mark) add('cap-mark', markSvg);
      if (spec.tag) add('cap-tag', spec.tag);
      spec.lines.forEach((line) => { const n = add('cap-line', line); if (spec.size) n.style.fontSize = spec.size + 'px'; });
      if (spec.sub) add('cap-sub', spec.sub);
      host.appendChild(box);
      return { spec, box, parts };
    });
  }
  function layoutCaptions(caps) {
    for (const c of caps) c.box.style.top = Math.round((1080 - c.box.offsetHeight) / 2 - 20) + 'px';
  }
  function renderCaptions(caps, t) {
    for (const { spec, box, parts } of caps) {
      const live = t > spec.in - 0.05 && t < spec.out + 0.7;
      box.style.display = live ? '' : 'none';
      if (!live) continue;
      const x = smoothstep(spec.out, spec.out + 0.5, t);
      box.style.transform = `translateX(${-60 * x}px)`;
      box.style.opacity = 1 - x;
      parts.forEach((node, i) => {
        const k = spring(t - (spec.in + i * 0.12), 10, 0.9);
        node.style.opacity = clamp(k * 1.3);
        node.style.transform = `translateY(${(1 - k) * 26}px)`;
      });
    }
  }

  const LOGO_FRAME = 'M270 177 C284 166 300 160 319 160 H375 C415 160 447 190 447 231 V311 C447 352 416 383 376 383 H319 C300 383 284 377 270 367 C277 361 283 355 289 348 C298 355 308 358 320 358 H375 C402 358 423 338 423 311 V232 C423 205 402 185 375 185 H320 C308 185 298 188 289 195 C283 188 277 182 270 177 Z';
  const LOGO_RING = 'M204 160 C264 160 315 211 315 272 C315 333 265 383 204 383 C144 383 94 333 94 273 C94 213 144 160 204 160 Z M204 185 C158 185 119 225 119 273 C119 320 157 359 204 359 C220 359 235 355 247 348 C230 326 220 301 220 273 C220 244 230 218 247 196 C234 189 220 185 204 185 Z';
  const LOGO_LENS = 'M267 212 C282 229 291 250 291 273 C291 296 282 318 267 334 C252 317 244 296 244 273 C244 250 252 228 267 212 Z';
  const LOGO_SVG = `<svg viewBox="0 0 354 225"><g transform="translate(-94 -159)"><path fill="currentColor" d="${LOGO_FRAME}"/><path fill="currentColor" fill-rule="evenodd" d="${LOGO_RING}"/><path fill="#F1694D" d="${LOGO_LENS}"/></g></svg>`;

  window.Film = { clamp, lerp, smoothstep, easeInOutCubic, easeOutCubic, easeInCubic, spring, pulse,
    camera, applyCam, buildCaptions, layoutCaptions, renderCaptions, LOGO_FRAME, LOGO_RING, LOGO_LENS, LOGO_SVG };
  window.Motion = { clamp, lerp, smoothstep, easeInOutCubic, spring };
})();

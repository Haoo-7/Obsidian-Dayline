// Opening, 0–14.5s of the film: the bare Obsidian "毛坯房" (world A) dives into the 07-18 photo,
// which is the same pixels as calendar cell 18 (world B), then the camera pulls back to the month.
window.ready = false;
const { clamp, lerp, smoothstep, easeInOutCubic, spring } = Motion;
const $ = (id) => document.getElementById(id);
const easeOutCubic = (k) => 1 - Math.pow(1 - k, 3);
const CUT = 7.5;
const HD_WATER = '../source/media-hd/dayline-06-water.jpg';

// ---------- World A: bare window ----------
const ribbon = $('ribbon'), side = $('side'), edit = $('edit');
for (let i = 0; i < 6; i++) ribbon.insertAdjacentHTML('beforeend', `<i style="top:${16 + i * 40}px"></i>`);
for (let i = 0; i < 4; i++) side.insertAdjacentHTML('beforeend', `<i style="left:${18 + i * 30}px"></i>`);
const files = [];
for (let d = 1; d <= 21; d++) {
  const name = `2026-07-${String(d).padStart(2, '0')}`;
  files.push(name);
  if (d === 5) files.push(`${name}-evening`);
}
const rows = [['▾', 'Dayline Demo', 0, 'folder'], ['▾', 'Daily', 1, 'folder'],
  ...files.map((f) => ['', f, 2, f === '2026-07-18' ? 'active' : '']),
  ['▸', 'Media', 1, 'folder'], ['▸', 'Templates', 0, 'folder']];
rows.forEach(([caret, label, indent, cls], i) => {
  side.insertAdjacentHTML('beforeend',
    `<div class="row ${cls}" style="top:${56 + i * 28}px;padding-left:${10 + indent * 18}px"><span class="caret">${caret}</span>${label}</div>`);
});
const NOTE = [
  [100, 'mono', '---'], [124, 'mono', 'title: Low Tide / 低潮线'], [148, 'mono', 'date: 2026-07-18'],
  [172, 'mono', 'mood: 2'], [196, 'mono', 'location: Northstar Cove'], [220, 'mono', '---'],
  [262, 'h1', '<span class="dim"># </span>Low Tide / 低潮线'],
  [322, '', 'The small rhythm is still there. An image and a tiny audio marker'],
  [346, '', 'make the quiet part of the week visible.'],
];
NOTE.forEach(([y, cls, html]) => edit.insertAdjacentHTML('beforeend', `<div class="ln ${cls}" style="top:${y}px">${html}</div>`));
const EMBED_Y = 394, COL = 700, BOX_H = COL / 1.5;
const link = (path) => `<span class="dim">![[</span><span class="lnk">${path}</span><span class="dim">]]</span>`;
edit.insertAdjacentHTML('beforeend', `<div class="embed" id="box" style="top:${EMBED_Y}px"><img id="boxImg" src="${HD_WATER}"></div>`);
edit.insertAdjacentHTML('beforeend', `<div class="ln" id="embedText" style="top:${EMBED_Y}px">${link('Dayline Demo/Media/dayline-06-water.png')}</div>`);
edit.insertAdjacentHTML('beforeend', `<div class="ln" id="embed2" style="top:${EMBED_Y + 28}px">${link('Dayline Demo/Media/dayline-06-tone.wav')}</div>`);

// World coordinates: the window sits at the origin, the editor starts at (368, 44).
const BOX_C = [368 + 266 + COL / 2, 44 + EMBED_Y + BOX_H / 2];
const S_FULL = (1.5 * 1945) / COL;   // embed image displayed at 2917.5 × 1945 = cell 18 in world B at its first frame
// Camera keyframes; each blends in over its own window, so motion never stops between them.
const KEYS = [
  { F: [208, 330], A: [1352, 540], S: 2.05 },
  { win: [0, 3.7, easeOutCubic], F: [208, 560], A: [1352, 540], S: 2.2 },   // scroll down a wall of file names
  { win: [3.5, 5.2, easeInOutCubic], F: [984, 312], A: [960, 540], S: 1.6 }, // the note: raw text and a link
  { win: [5.0, 6.4, easeInOutCubic], F: BOX_C, A: [960, 540], S: 1.85 },     // the link opens into a photo
  { win: [6.2, CUT, easeInOutCubic], F: BOX_C, A: [960, 540], S: S_FULL },   // photo fills the frame, velocity 0
];
function cameraA(t) {
  let F = [...KEYS[0].F], A = [...KEYS[0].A], logS = Math.log(KEYS[0].S);
  for (let i = 1; i < KEYS.length; i++) {
    const [a, b, ease] = KEYS[i].win, e = ease(clamp((t - a) / (b - a))), p = KEYS[i - 1], k = KEYS[i];
    for (const j of [0, 1]) { F[j] += e * (k.F[j] - p.F[j]); A[j] += e * (k.A[j] - p.A[j]); }
    logS += e * (Math.log(k.S) - Math.log(p.S));
  }
  const s = Math.exp(logS);
  return { s, tx: A[0] - F[0] * s, ty: A[1] - F[1] * s };
}

// ---------- World B: the month calendar ----------
const worldA = $('worldA'), worldB = $('worldB');
const cal = DaylineCal.build(worldB, { mediaBase: '../source/media', srcFor: (day) => (day === 18 ? HD_WATER : null) });
const C = cal.CELL, focus = cal.cells[18];
const fx = focus.x + C / 2, fy = focus.y + C / 2;
const chrome = focus.el.querySelectorAll('.dl-num, .dl-cloud, .dl-mood');
const S0 = 1945 / C, SF = 1.02, PUSH = 0.035;
const PF = [800 + fx * SF, (1080 - cal.H * SF) / 2 + fy * SF];
function cameraB(u) {
  const e = easeInOutCubic(clamp((u - 0.35) / 4.0));
  const logS = Math.log(S0) + PUSH * smoothstep(0, 0.9, u) + e * (Math.log(SF) - Math.log(S0) - PUSH);
  const s = Math.exp(logS), m = smoothstep(0.3, 1, e);
  return { s, e, tx: lerp(960, PF[0], m) - fx * s, ty: lerp(540, PF[1], m) - fy * s };
}

function rise(id, t0, t, exitAt) {
  const k = spring(t - t0, 10, 0.9), node = $(id);
  const x = exitAt === undefined ? 0 : smoothstep(exitAt, exitAt + 0.5, t);
  node.style.opacity = clamp(k * 1.3) * (1 - x);
  node.style.transform = `translate(${-60 * x}px, ${(1 - k) * 26}px)`;
}

window.render = function (t) {
  const inA = t < CUT;
  worldA.style.display = inA ? '' : 'none';
  worldB.style.display = inA ? 'none' : '';
  if (inA) {
    const cam = cameraA(t);
    worldA.style.transform = `translate(${cam.tx}px, ${cam.ty}px) scale(${cam.s})`;
    const k = spring(t - 5.3, 14, 0.8);
    $('box').style.height = 24 + (BOX_H - 24) * k + 'px';
    $('box').style.opacity = clamp(k * 2.5);
    $('boxImg').style.transform = `scale(${1.06 - 0.06 * k})`;
    $('embedText').style.opacity = 1 - smoothstep(5.3, 5.42, t);
    $('embed2').style.top = EMBED_Y + 28 + (BOX_H - 24 + 8) * k + 'px';
  } else {
    const cam = cameraB(t - CUT);
    worldB.style.transform = `translate(${cam.tx}px, ${cam.ty}px) scale(${cam.s})`;
    focus.shade.style.opacity = 0.35 * smoothstep(0.15, 0.55, cam.e);
    for (const node of chrome) node.style.opacity = smoothstep(0.08, 0.3, cam.e);
    const lift = smoothstep(0.6, 1, cam.e);
    focus.el.style.zIndex = 3;
    focus.el.style.boxShadow = `0 0 0 ${3 * lift}px #7B61FF, 0 ${14 * lift}px ${36 * lift}px rgba(23,25,30,${0.22 * lift})`;
  }
  rise('a1', 0.25, t, 3.7);
  rise('a2', 0.6, t, 3.75);
  ['b0', 'b1', 'b2', 'b3'].forEach((id, i) => rise(id, CUT + 3.6 + i * 0.16, t));
};

const boxImg = $('boxImg');
Promise.all([document.fonts.ready, cal.loaded, boxImg.decode().catch(() => {})])
  .then(() => { window.render(0); window.ready = true; });

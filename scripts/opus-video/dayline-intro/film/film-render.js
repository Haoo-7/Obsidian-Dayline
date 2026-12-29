// Film render: window.render(t) draws second t. No state survives between frames.

// ---------- World A: shot 0 and shot 8 ----------
function renderA(t) {
  const on = t < CUT || (t >= 65.9 && t < 72.95);
  aShadow.style.display = on ? '' : 'none';
  if (!on) return;
  if (t < CUT) {
    Film.applyCam(worldA, Film.camera(KEYS_A, t));
    const k = spring(t - 5.3, 14, 0.8);
    bare.setEmbed(k, smoothstep(5.3, 5.42, t));
    bare.setLater(false);
    aWrap.style.transform = aWrap.style.clipPath = aShadow.style.filter = '';
    aWrap.style.visibility = 'visible';
    aShadow.style.opacity = 1;
    return;
  }
  // Shot 8: the back face of the flip is this window, still raw Markdown, nothing moved.
  Film.applyCam(worldA, Film.camera(KEYS_A8, t));
  bare.setEmbed(0, 0);
  bare.setLater(true);                                                // the note made in shot 3 is just another file
  const f = easeInOutCubic(clamp((t - 65.7) / 0.6));
  const dip = 1 - 0.06 * Math.sin(Math.PI * f);
  const ang = f < 0.5 ? 90 : -90 + 180 * (f - 0.5);             // back face turns in from -90° to 0°
  aWrap.style.transformOrigin = `${SQ.x + SQ.w / 2}px ${SQ.y + SQ.h / 2}px`;
  aWrap.style.transform = `perspective(1800px) rotateY(${ang}deg) scale(${dip})`;
  aWrap.style.visibility = f > 0.5 ? 'visible' : 'hidden';
  const open = easeInOutCubic(clamp((t - 66.3) / 1.5));
  const ins = [SQ.y * (1 - open), (1920 - SQ.x - SQ.w) * (1 - open), (1080 - SQ.y - SQ.h) * (1 - open), SQ.x * (1 - open)];
  aWrap.style.clipPath = `inset(${ins.map((v) => v.toFixed(2) + 'px').join(' ')} round ${(12 * (560 / 96) * (1 - open)).toFixed(2)}px)`;
  const glow = smoothstep(65.7, 66.0, t) * (1 - smoothstep(66.6, 67.2, t));
  aShadow.style.filter = glow > 0 ? `drop-shadow(0 ${30 * glow}px ${40 * glow}px rgba(23,25,30,${0.22 * glow}))` : '';
  aShadow.style.opacity = 1 - smoothstep(72.7, 72.95, t);
}

// ---------- World B: shots 1–7 ----------
function renderB(t) {
  const on = t >= CUT && t < 59.0;
  worldB.style.display = on ? '' : 'none';
  if (!on) return null;
  const cam = Film.camera(KEYS_B, t);
  Film.applyCam(worldB, cam);
  worldB.style.opacity = 1 - smoothstep(58.2, 58.9, t);
  const e1 = easeInOutCubic(clamp((t - CUT - 0.35) / 4.0));             // shot 1 pull-back progress

  // Fog over the cells that are not the subject of the current shot.
  const fog2 = smoothstep(15.6, 16.4, t) * (1 - smoothstep(22.2, 22.6, t));
  const fog3 = smoothstep(22.4, 23.0, t) * (1 - smoothstep(31.8, 32.4, t));
  const fog4 = smoothstep(33.0, 33.6, t) * (1 - smoothstep(39.0, 39.6, t));
  const fog5 = smoothstep(42.4, 42.9, t) * (1 - smoothstep(46.6, 47.1, t));
  const lift = pulse(t, 15.4, 22.0, 15, 0.72);
  const ringK = smoothstep(0.6, 1, e1) * (1 - smoothstep(22.95, 23.1, t) + smoothstep(27.75, 27.95, t));
  for (const [key, cell] of Object.entries(cal.cells)) {
    const day = Number(key);
    const focus2 = day === 5 || day === 18, week = day >= 15 && day <= 21;
    const clickable = day === 18 || day === 24;                       // shot 3 points at these two
    const fog = Math.max(focus2 ? 0 : fog2, clickable ? 0 : fog3, week ? 0 : fog4, fog5);
    cell.veil.style.opacity = 0.62 * fog;
    if (focus2) {
      cell.el.style.transform = `scale(${1 + 0.06 * lift})`;
      cell.el.style.zIndex = 3;
      // Cell 18 keeps the active-date ring and a soft lift; shot 2 lifts both focus cells higher.
      const ring = day === 18 ? `0 0 0 ${3 * ringK}px #7B61FF,` : '';
      const w = day === 18 ? Math.max(lift, 0.7 * ringK) : lift;
      cell.el.style.boxShadow = `${ring} 0 ${18 * w}px ${40 * w}px rgba(23,25,30,${0.28 * w})`;
    }
  }
  // Cell 18 starts as a bare photo (it is the photo from the note) and grows its chrome while pulling back.
  const c18 = cal.cells[18];
  const chromeIn = smoothstep(0.08, 0.3, e1);
  const chromeRec = 1 - smoothstep(CLICK18, CLICK18 + 0.1, t) + smoothstep(27.75, 27.95, t);   // hidden while its note is open
  c18.shade.style.opacity = 0.35 * smoothstep(0.15, 0.55, e1);
  c18.num.style.opacity = c18.wx.style.opacity = chromeIn * chromeRec;

  // Cell 24: pressed, then filled once its note exists (and it stays a written day from here on).
  const made = spring(t - CREATED, 18, 0.7);
  c24.fill.style.opacity = clamp(made);
  c24.num.style.color = made > 0.5 ? '#fff' : '';
  c24.num.style.opacity = t > 29.75 && t < 31.75 ? 0 : 1;
  const press24 = Math.sin(Math.PI * clamp((t - CLICK24 + 0.05) / 0.25));
  c24.el.style.transform = `scale(${(1 - 0.05 * press24) * (1 + 0.06 * Math.sin(Math.PI * clamp((t - CREATED) / 0.35)))})`;
  c24.el.style.zIndex = t > CLICK24 - 0.1 && t < 32.5 ? 3 : '';

  renderMood(t, chromeIn * chromeRec);
  renderWeather(t);
  Timeline.render(tl, t);
  tl.caret.style.setProperty('--qw', tl.q.offsetWidth + 'px');
  return cam;
}

// Shot 5: weather card opens above the grid, then 去年今日 blooms into a photo wall.
function renderWeather(t) {
  const open = spring(t - 40.3, 13, 0.82) - spring(t - 47.0, 13, 0.9);
  cal.setSlot(SLOT_H * clamp(open, 0, 1.08));
  wb.wxMain.style.opacity = smoothstep(40.6, 41.0, t);
  wb.wxMain.style.transform = `translateY(${(1 - spring(t - 40.55, 12, 0.85)) * 22}px)`;
  wb.rule.style.opacity = smoothstep(40.8, 41.1, t);
  wb.strip.style.opacity = smoothstep(40.9, 41.3, t);
  wb.strip.style.transform = `translateY(${(1 - spring(t - 40.85, 12, 0.85)) * 22}px) scale(${1 - 0.03 * pulse(t, 42.2, 42.45, 26, 0.8)})`;
  wb.strip.style.background = `rgba(23,25,30,${0.05 * pulse(t, 42.2, 42.45, 26, 0.8)})`;
  const bloom = spring(t - 42.5, 13, 0.8);
  const exit = smoothstep(46.5, 47.0, t);
  wb.panel.style.display = bloom > 0.001 && exit < 1 ? '' : 'none';
  const from = { x: cal.PAD + 34, y: cal.SLOT_Y + 14 + 208, w: cal.W - cal.PAD * 2 - 68, h: 96 };
  const to = { x: 60, y: 520, w: 880, h: 470 };
  const r = { x: lerp(from.x, to.x, bloom), y: lerp(from.y, to.y, bloom), w: lerp(from.w, to.w, bloom), h: lerp(from.h, to.h, bloom) };
  Object.assign(wb.panel.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px', borderRadius: lerp(14, 22, bloom) + 'px' });
  wb.panel.style.opacity = clamp(bloom * 3) * (1 - exit);
  wb.panel.style.transform = `scale(${1 - 0.04 * exit})`;
  wb.inner.style.transform = `scale(${r.w / 880})`;
  wb.inner.style.transformOrigin = '0 0';
  wb.cards.forEach((card, i) => {
    const k = spring(t - (43.125 + i * 0.625), 13, 0.7);
    card.style.opacity = clamp(k * 1.5);
    card.style.transform = `translateY(${(1 - k) * -70}px) rotate(${(1 - k) * (i - 1) * 4}deg)`;
  });
}
// Shot 4: cell 18's mood dot pops out, splits into the five-level scale, and the week flies into a chart.
const BAND = [500, 1290];
const dotAt = (day) => [cal.cells[day].x + 21.5, cal.cells[day].y + C - 21.5];
const arc = (a, b, k, lift) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k) - lift * Math.sin(Math.PI * k)];
const place = (node, x, y, s = 1, o = 1) => {
  node.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
  node.style.opacity = o;
  node.style.display = o > 0.001 ? '' : 'none';
};
function renderMood(t, chrome18) {
  const out = smoothstep(39.0, 39.6, t);
  wb.chart.style.opacity = smoothstep(33.2, 33.7, t) * (1 - out);
  wb.chart.style.transform = `translateY(${(1 - spring(t - 33.2, 12, 0.85)) * 40 + out * 40}px)`;

  // One dot leaves cell 18 (the real dot hides while its copy is away).
  const pop = spring(t - 33.0, 16, 0.6);
  const fly = easeInOutCubic(clamp((t - 33.2) / 0.8));
  const [px, py] = arc(dotAt(18), BAND, fly, 160);
  place(wb.popDot, px, py, 0.5 + 0.5 * pop, (t > 33.0 ? 1 : 0) * (1 - smoothstep(34.0, 34.15, t)));

  // Five dots spread into a scale, then stand up as the chart's axis.
  const axis = easeInOutCubic(clamp((t - 35.4) / 0.8));
  wb.scaleDots.forEach(({ s, dot, label }, i) => {
    const k = spring(t - (34.0 + i * 0.06), 14, 0.65);
    const band = [lerp(BAND[0], BAND[0] - 260 + i * 130, k), BAND[1]];
    const ax = [220, wb.LEVEL_Y(s)];
    const x = lerp(band[0], ax[0], axis), y = lerp(band[1], ax[1], axis);
    place(dot, x, y, lerp(0.6 + 0.4 * clamp(k), 0.7, axis), (t > 34.0 ? 1 : 0) * (1 - out));
    // Labels sit under the band, then right-align beside the axis.
    const lx = lerp(band[0] - 30, ax[0] - 36 - 60, axis), ly = lerp(band[1] + 38, ax[1] - 21, axis);
    place(label, lx, ly, 1, smoothstep(34.4, 34.8, t) * (1 - out));
  });
  wb.guides.forEach((line, i) => {
    const d = clamp((t - (35.9 + i * 0.08)) / 0.5);
    line.setAttribute('x2', lerp(250, 940, easeOutCubic(d)));
    line.style.opacity = (d > 0 ? 1 : 0) * (1 - out);
  });

  // The week's real moods fly from their cells to the chart, then back home.
  const pts = [];
  wb.days.forEach(({ day, i, dot, label, score }) => {
    const go = easeInOutCubic(clamp((t - (36.2 + i * 0.15)) / 0.7));
    const back = easeInOutCubic(clamp((t - (39.2 + i * 0.05)) / 0.6));
    const home = dotAt(day), target = [wb.DAY_X(i), wb.LEVEL_Y(score)];
    const [x, y] = back > 0 ? arc(target, home, back, 120) : arc(home, target, go, 120);
    const away = go > 0 && back < 1;
    const land = 0.08 * Math.sin(Math.PI * clamp((t - (36.9 + i * 0.15)) / 0.3));
    place(dot, x, y, lerp(0.5, 0.75, back > 0 ? 1 - back : go) + land, away ? 1 : 0);
    // A cell's own dot hides while its copy is away; cell 18's already left with the pop at 33.0.
    const gone = day === 18 ? t > 33.0 && back < 1 : away;
    cal.cells[day].mood.style.opacity = gone ? 0 : day === 18 ? chrome18 : 1;
    place(label, wb.DAY_X(i), wb.CH.y + 440, 1, smoothstep(36.9 + i * 0.15, 37.2 + i * 0.15, t) * (1 - out));
    pts.push(target);
  });
  const local = pts.map(([x, y]) => `${x - wb.CH.x},${y - wb.CH.y}`).join(' ');
  wb.poly.setAttribute('points', local);
  const len = pts.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
  wb.poly.setAttribute('stroke-dasharray', len);
  const drawn = easeInOutCubic(clamp((t - 37.4) / 1.0));
  wb.poly.setAttribute('stroke-dashoffset', len * (1 - drawn));
  wb.poly.style.opacity = (drawn > 0 ? 1 : 0) * (1 - out);       // a round cap would leave a dot before the draw starts
}
// Shot 3: click 18 → its note opens; click empty 24 → Dayline asks → 创建 → the new note opens.
const WIN = { x: 720, y: 239, w: 1072, h: 643 };
const WIN2 = { x: 860, y: 320, w: 780, h: 420 };                 // a fresh note is small: title and a caret
const CLICK18 = 23.0, CLICK24 = 28.5, CLICK_CTA = 29.45, CREATED = 29.6;
function renderDesk(t, cam) {
  const k1 = cam ? spring(t - 23.05, 13, 0.82) - spring(t - 27.3, 13, 0.9) : 0;
  const k2 = cam ? spring(t - 29.75, 13, 0.82) - spring(t - 31.2, 13, 0.9) : 0;
  const second = t >= 29.0, k = second ? k2 : k1;
  note.win.style.display = k > 0.002 ? '' : 'none';
  if (k > 0.002) {
    const c = cal.cells[second ? 24 : 18], to = second ? WIN2 : WIN;
    const [x0, y0] = cam.at(c.x, c.y);
    const s0 = C * cam.s;
    Object.assign(note.win.style, { left: lerp(x0, to.x, k) + 'px', top: lerp(y0, to.y, k) + 'px',
      width: lerp(s0, to.w, k) + 'px', height: lerp(s0, to.h, k) + 'px', borderRadius: lerp(15 * cam.s, 18, clamp(k)) + 'px' });
    const cover = 1 - smoothstep(0.25, 0.6, k);
    note.photo.style.opacity = second ? 0 : cover;
    note.fill.style.opacity = second ? cover : 0;
    note.view.style.opacity = smoothstep(0.5, 0.85, k);
    note.tab.textContent = second ? '2026-07-24' : '2026-07-18';
    note.n18.style.display = second ? 'none' : '';
    note.n24.style.display = second ? '' : 'none';
    note.n18.style.transform = `translateY(${-300 * easeInOutCubic(clamp((t - 24.4) / 2.6))}px)`;
    note.caret.style.opacity = Math.floor((t - 29.75) * 2.4) % 2 === 0 ? 1 : 0;
  }
  // Dayline's create-note modal.
  const m = spring(t - 28.6, 20, 0.78), mOut = smoothstep(CLICK_CTA + 0.05, CLICK_CTA + 0.25, t);
  const mOn = t > 28.6 && mOut < 1;
  modal.back.style.display = modal.box.style.display = mOn ? '' : 'none';
  if (mOn) {
    modal.back.style.opacity = clamp(m * 1.5) * (1 - mOut);
    modal.box.style.opacity = clamp(m * 1.5) * (1 - mOut);
    modal.box.style.transform = `scale(${(0.94 + 0.06 * m) * (1 - 0.03 * mOut)})`;
  }
}

// The pointer: world targets go through the live camera, the modal button is a screen point.
function renderPointer(t, cam) {
  let pts = null, clicks = [], alpha = 0;
  if (cam && t > 22.2 && t < 30.2) {
    const cell = (d) => cam.at(cal.cells[d].x + C / 2 + 8, cal.cells[d].y + C / 2 + 10);
    pts = [{ t: 22.25, p: [1760, 990] }, { t: 22.95, p: cell(18) }, { t: 27.8, p: cell(18) },
      { t: 28.4, p: cell(24) }, { t: 29.3, p: modal.cta }, { t: 30.2, p: modal.cta }];
    clicks = [CLICK18, CLICK24, CLICK_CTA];
    alpha = smoothstep(22.2, 22.45, t) * (1 - smoothstep(23.2, 23.45, t)) + smoothstep(27.75, 27.95, t) * (1 - smoothstep(29.7, 30.0, t));
  } else if (cam && t > 47.8 && t < 52.6) {
    const plan = Timeline.cursorPlan();
    pts = plan.pts.map(({ t: tt, w }) => ({ t: tt, p: cam.at(w[0], w[1]) }));
    clicks = plan.clicks;
    alpha = smoothstep(47.85, 48.1, t) * (1 - smoothstep(52.2, 52.5, t));
  }
  Ui.drawCursor(cursor, t, pts || [{ t: 0, p: [0, 0] }], clicks, pts ? alpha : 0);
}

// Shot 8: the phone's cell 18 (handed over by mobile.js at 64.9) flips; its back face is world A.
function renderFlip(t) {
  const f = easeInOutCubic(clamp((t - 65.7) / 0.6));
  const on = t >= 64.9 && f < 0.5;
  flip.style.display = on ? '' : 'none';
  if (!on) return;
  const dip = 1 - 0.06 * Math.sin(Math.PI * f);
  flip.style.transform = `translate(${SQ.x}px, ${SQ.y}px) perspective(1800px) rotateY(${180 * f}deg) scale(${dip})`;
}

// Shot 9: the window becomes a .md file, the file becomes the coral lens, the logo assembles around it.
function renderEnd(t) {
  // The lock lands at 75.0, on the bar where the music's last chord starts to ring (sync.js).
  const docIn = smoothstep(72.7, 72.9, t), toLens = easeInOutCubic(clamp((t - 73.4) / 0.8));
  const docOn = t > 72.7 && t < 74.3;
  doc.style.display = docOn ? '' : 'none';
  if (docOn) {
    // The file rides on the shrinking window's centre (which lands on the lens at 72.9).
    const [cx, cy] = t < 72.9 ? Film.camera(KEYS_A8, t).at(800, 500) : LENS_C;
    const w = lerp(150, 48, toLens), h = lerp(190, 124, toLens);
    Object.assign(doc.style, { width: w + 'px', height: h + 'px', borderRadius: lerp(18, 24, toLens) + 'px' });
    doc.style.transform = `translate(${cx - w / 2}px, ${cy - h / 2}px) scale(${0.85 + 0.15 * spring(t - 72.7, 14, 0.75)})`;
    doc.style.opacity = docIn * (1 - smoothstep(73.9, 74.2, t));
  }
  const on = t > 73.8;
  endLogo.style.display = endText.style.display = on ? '' : 'none';
  if (!on) return;
  const lock = 1 + 0.035 * Math.sin(Math.PI * clamp((t - 75.0) / 0.35));
  endLogo.style.transform = `translate(500px, 426px) scale(${lock})`;
  endLogo.style.transformOrigin = '50% 50%';
  logoLens.style.opacity = smoothstep(73.9, 74.2, t);
  const ring = spring(t - 74.3, 11, 0.86), frame = spring(t - 74.45, 11, 0.86);
  logoRing.style.transform = `translateX(${(1 - ring) * -260}px)`;
  logoRing.style.opacity = clamp(ring * 2);
  logoFrame.style.transform = `translateX(${(1 - frame) * 260}px)`;
  logoFrame.style.opacity = clamp(frame * 2);
  endText.style.transform = 'translate(924px, 418px)';
  endParts.forEach((node, i) => {
    const k = spring(t - (75.1 + i * 0.14), 10, 0.9);
    node.style.opacity = clamp(k * 1.3);
    node.style.transform = `translateY(${(1 - k) * 26}px)`;
  });
}

// Shot 2: callouts pinned to cell 18 / cell 5, projected through world B's camera.
function renderPills(t, cam) {
  const live = cam && t > 15.5 && t < 22.5;
  $('pills').style.display = $('lines').style.display = live ? '' : 'none';
  if (!live) return;
  const grow = 1 + 0.06 * pulse(t, 15.4, 22.0, 15, 0.72);
  const c18 = cal.cells[18];
  const retract = smoothstep(21.8, 22.2, t);
  CALLOUTS.forEach((c, i) => {
    const { pill, line, dot } = pills[i];
    const cell = cal.cells[c.day];
    const px = cell.x + C / 2 + (PART[c.part][0] - C / 2) * grow, py = cell.y + C / 2 + (PART[c.part][1] - C / 2) * grow;
    const [tx, ty] = cam.at(px, py);
    const [ax, ay] = cam.at(c18.x + C / 2 + c.at[0] / 1.2, c18.y + C / 2 + c.at[1] / 1.2);
    const ring = RING[c.part] * cam.s / 1.2;
    const len = Math.hypot(ax - tx, ay - ty);
    const sx = tx + ((ax - tx) / len) * ring, sy = ty + ((ay - ty) / len) * ring;
    const draw = clamp((t - c.t0) / 0.28) * (1 - retract);
    const k = spring(t - c.t0, 22, 0.8);
    line.setAttribute('x1', sx); line.setAttribute('y1', sy);
    line.setAttribute('x2', lerp(sx, ax, draw)); line.setAttribute('y2', lerp(sy, ay, draw));
    line.style.opacity = draw > 0 ? 1 : 0;
    dot.setAttribute('cx', tx); dot.setAttribute('cy', ty);
    if (ring) {
      dot.setAttribute('r', ring * (0.6 + 0.4 * clamp(k)));
      dot.setAttribute('fill', 'none'); dot.setAttribute('stroke', '#fff'); dot.setAttribute('stroke-width', '3');
      dot.style.filter = 'drop-shadow(0 1px 3px rgba(0,0,0,.45))';
    } else {
      dot.setAttribute('r', 6 * clamp(k * 1.4));
      dot.setAttribute('fill', '#17191E'); dot.setAttribute('stroke', '#fff'); dot.setAttribute('stroke-width', '2.5');
    }
    dot.style.opacity = clamp(k * 1.4) * (1 - retract);
    const pk = spring(t - c.t0 - 0.12, 22, 0.8);
    pill.style.transform = `translate(${ax - pill.offsetWidth / 2}px, ${ay - pill.offsetHeight / 2 + (1 - pk) * 14}px) scale(${(0.86 + 0.14 * pk) * (1 - 0.1 * retract)})`;
    pill.style.opacity = clamp(pk * 1.6) * (1 - retract);
  });
}

// render(t) takes song time; everything above is laid out in film time (see sync.js).
window.render = function (songT) {
  drawFilm(Sync.tauOf(songT));
};
function drawFilm(t) {
  renderA(t);
  const cam = renderB(t);
  renderDesk(t, cam);
  renderPills(t, cam);
  renderPointer(t, cam);
  Mobile.render(mob, t, SQ);
  renderFlip(t);
  renderEnd(t);
  Film.renderCaptions(caps, t);
}

Promise.all([document.fonts.ready, cal.loaded, bare.loaded, wb.loaded, note.loaded, tl.loaded, mob.loaded,
  flipCell.img.decode().catch(() => {})]).then(() => {
  Film.layoutCaptions(caps);
  window.render(0);
  window.ready = true;
});

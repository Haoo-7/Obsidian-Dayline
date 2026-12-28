// Redrawn interaction pieces: a pointer, the Obsidian note window of shot 3 and Dayline's create-note modal.
// Text in the modal is Dayline's own zh-CN copy (createNoteTitle / createNotePrompt / cancel / createNoteAction).
(function () {
  const { clamp, lerp, easeInOutCubic } = Film;
  const ARROW = '<svg viewBox="0 0 26 38" width="26" height="38"><path d="M2 2 L2 30 L9 24 L14 35 L19 33 L14 22 L23 22 Z" fill="#111" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/></svg>';
  const LINES = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 6h16M3 11h16M3 16h10" stroke="#9AA0A8" stroke-width="2" stroke-linecap="round"/></svg>';
  const LIGHTS = '<span style="left:16px;background:#FF5F57"></span><span style="left:36px;background:#FEBC2E"></span><span style="left:56px;background:#28C840"></span>';

  function el(parent, cls, html, tag = 'div') {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (html) node.innerHTML = html;
    parent.appendChild(node);
    return node;
  }

  // ---- Pointer: eased moves between waypoints, a press dip and a ripple on each click.
  function makeCursor(host) {
    const ring = el(host, 'ptr-ring');
    const arrow = el(host, 'ptr', ARROW);
    return { arrow, ring };
  }
  function pathAt(pts, t) {
    if (t <= pts[0].t) return pts[0].p;
    for (let i = 1; i < pts.length; i++) {
      if (t <= pts[i].t) {
        const k = easeInOutCubic((t - pts[i - 1].t) / (pts[i].t - pts[i - 1].t));
        return [lerp(pts[i - 1].p[0], pts[i].p[0], k), lerp(pts[i - 1].p[1], pts[i].p[1], k)];
      }
    }
    return pts[pts.length - 1].p;
  }
  // pts: [{t, p:[x, y]}] in screen px; clicks: [t]; alpha: 0–1.
  function drawCursor(cur, t, pts, clicks, alpha) {
    cur.arrow.style.display = cur.ring.style.display = alpha > 0.001 ? '' : 'none';
    if (alpha <= 0.001) return;
    const [x, y] = pathAt(pts, t);
    let press = 0, ring = null;
    for (const c of clicks) {
      press = Math.max(press, Math.sin(Math.PI * clamp((t - c + 0.06) / 0.2)));
      if (t >= c && t - c < 0.45) ring = { k: (t - c) / 0.45, at: pathAt(pts, c) };
    }
    cur.arrow.style.transform = `translate(${x - 2}px, ${y - 2}px) scale(${1.5 * (1 - 0.14 * press)})`;
    cur.arrow.style.opacity = alpha;
    cur.ring.style.opacity = ring ? 0.8 * (1 - ring.k) * alpha : 0;
    if (ring) cur.ring.style.transform = `translate(${ring.at[0]}px, ${ring.at[1]}px) scale(${0.4 + ring.k})`;
  }

  // ---- Shot 3 window: one frame, two notes (07-18 opened, 07-24 just created) and two cell covers.
  function makeNoteWindow(host, { waterSrc }) {
    const win = el(host, 'rec');
    el(win, 'rec-bar', LIGHTS);
    const tab = el(win, 'rec-tab', '2026-07-18');
    const view = el(win, 'note-view');
    const row = (i, k, v) => `<div class="nd-row" style="top:${170 + i * 50}px"><span class="ic">${LINES}</span><span class="k">${k}</span><span class="v">${v}</span></div>`;
    const pill = (s) => `<span class="nd-pill">${s}</span>`;
    const n18 = el(view, 'note-doc', `<div class="nd-title">2026-07-18</div><div class="nd-ph">笔记属性</div>
      ${row(0, 'title', 'Low Tide / 低潮线')}${row(1, 'date', '2026/07/18')}${row(2, 'mood', '2')}
      ${row(3, 'mood_labels', pill('calm') + pill('grateful'))}${row(4, 'location', 'Northstar Cove')}
      ${row(5, 'tags', pill('public-demo') + pill('july-showcase') + pill('media'))}
      <div class="nd-h1">Low Tide / 低潮线</div>
      <div class="nd-p">The small rhythm is still there. An image and a tiny audio marker<br>make the quiet part of the week visible.</div>
      <img class="nd-img" src="${waterSrc}">`);
    const n24 = el(view, 'note-doc', '<div class="nd-title">2026-07-24</div><div class="nd-caret"></div>');
    const caret = n24.querySelector('.nd-caret');
    const photo = el(win, 'rec-photo', `<img src="${waterSrc}"><i></i>`);
    const fill = el(win, 'rec-fill');
    return { win, tab, view, n18, n24, caret, photo, fill, loaded: n18.querySelector('img').decode().catch(() => {}) };
  }

  // ---- Dayline's create-note confirm modal.
  function makeModal(host) {
    const back = el(host, 'mdl-back');
    const box = el(host, 'mdl', '<h3>创建日记</h3><p>2026-07-24 还没有日记，是否创建？</p><div class="b cancel">取消</div><div class="b cta">创建</div>');
    return { back, box, cta: [1507, 606] };                // 创建 button centre on screen (box at 1030, 420, 560 × 240)
  }

  window.Ui = { makeCursor, drawCursor, pathAt, makeNoteWindow, makeModal, LIGHTS };
})();

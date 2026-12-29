// Dayline month calendar redrawn for video. World units are CSS px at camera scale 1.
// Data mirrors showcase/Dayline Demo/Daily (July 2026, week starts Monday).
(function () {
  const MOOD = { 2: '#ee6a54', 1: '#f0b34f', 0: '#55b6c9', '-1': '#4d6fb8', '-2': '#7652c7' };
  // day: [cover, mood, entries]
  const DAYS = {
    1: ['02-field', 1], 2: ['02-field', 2], 3: ['03-table', 0], 4: ['04-garden', 2],
    5: ['05-night', 1, 2], 6: ['06-water', 1], 7: ['01-tide', 2], 8: ['03-table', 1],
    9: ['05-night', 0], 10: ['04-garden', 2], 11: ['03-table', -1], 12: ['04-garden', 2],
    13: ['01-tide', 1], 14: ['02-field', 2], 15: ['03-table', 0], 16: ['04-garden', 1],
    17: ['05-night', -1], 18: ['06-water', 2], 19: ['01-tide', 1], 20: ['02-field', 2],
    21: ['03-table', 2],
  };
  const CELL = 128, GAP = 6, PAD = 34, GRID_Y = 152, FIRST_COL = 2, DAY_COUNT = 31;
  const W = PAD * 2 + 7 * CELL + 6 * GAP;           // 1000
  const H = GRID_Y + 5 * CELL + 4 * GAP + PAD;      // 850

  const CLOUD = '<svg viewBox="0 0 32 24" width="100%" height="100%"><path fill="#fff" d="M9 22h15.5a6.5 6.5 0 0 0 .9-12.94A8.5 8.5 0 0 0 9.3 8.1 7 7 0 0 0 9 22z"/></svg>';
  const CHEVRON = (dir) => `<svg viewBox="0 0 24 24" width="26" height="26"><path d="${dir < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'}" fill="none" stroke="#3A3F47" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  const CSS = `
  .dl-card{position:absolute;left:0;top:0;width:${W}px;height:${H}px;background:#FBFBFA;border-radius:30px;
    box-shadow:0 0 0 1px #E3E6E2,0 1px 0 rgba(23,25,30,.04),0 30px 80px rgba(23,25,30,.12)}
  /* The edge is a shadow, not a border: a border would shift every cell by 1px, which the camera magnifies 15x. */
  .dl-head{position:absolute;left:${PAD}px;right:${PAD}px;top:${PAD}px;height:56px;display:flex;gap:12px}
  .dl-btn{width:56px;height:56px;border-radius:14px;background:#ECEEEB;display:flex;align-items:center;justify-content:center}
  .dl-title{flex:1;height:56px;border-radius:14px;background:#ECEEEB;display:flex;align-items:center;justify-content:center;
    font-size:26px;font-weight:700;color:#17191E;letter-spacing:.5px}
  .dl-week{position:absolute;left:${PAD}px;top:112px;width:${7 * CELL + 6 * GAP}px;height:30px;display:grid;
    grid-template-columns:repeat(7,1fr);column-gap:${GAP}px;text-align:center;font-size:19px;font-weight:500;color:#8A9097;line-height:30px}
  .dl-cell{position:absolute;width:${CELL}px;height:${CELL}px;border-radius:15px;overflow:hidden;background:#EDEFEC}
  .dl-cell img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
  .dl-shade{position:absolute;inset:0;background:#000;opacity:.35}
  .dl-num{position:absolute;left:13px;top:11px;font-size:30px;font-weight:700;line-height:1;color:#fff;
    text-shadow:0 1px 4px rgba(0,0,0,.55);font-variant-numeric:tabular-nums}
  .dl-empty .dl-num{color:#A3A8AE;text-shadow:none;font-weight:600}
  .dl-cloud{position:absolute;right:12px;top:13px;width:30px;height:23px;filter:drop-shadow(0 1px 2px rgba(0,0,0,.35))}
  .dl-mood{position:absolute;left:14px;bottom:14px;width:15px;height:15px;border-radius:50%;box-sizing:border-box;
    border:2.5px solid rgba(255,255,255,.92);box-shadow:0 1px 3px rgba(0,0,0,.35)}
  .dl-count{position:absolute;right:13px;bottom:11px;font-size:22px;font-weight:700;line-height:1;color:#fff;
    text-shadow:0 1px 4px rgba(0,0,0,.7);font-variant-numeric:tabular-nums}
  .dl-veil{position:absolute;inset:0;background:#F4F6F3;opacity:0;pointer-events:none}`;

  function el(tag, cls, html) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (html) node.innerHTML = html;
    return node;
  }

  // srcFor(day, cover) may return a sharper file for cells the camera flies into.
  function build(root, { mediaBase, srcFor }) {
    if (!document.getElementById('dl-css')) {
      const style = el('style');
      style.id = 'dl-css';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    const card = el('div', 'dl-card');
    card.appendChild(el('div', 'dl-head',
      `<div class="dl-btn">${CHEVRON(-1)}</div><div class="dl-title">2026年7月</div><div class="dl-btn">${CHEVRON(1)}</div>`));
    card.appendChild(el('div', 'dl-week', '一二三四五六日'.split('').map((d) => `<span>${d}</span>`).join('')));

    const cells = {};
    const images = [];
    for (let day = 1; day <= DAY_COUNT; day++) {
      const index = day + FIRST_COL - 1;
      const x = PAD + (index % 7) * (CELL + GAP);
      const y = GRID_Y + Math.floor(index / 7) * (CELL + GAP);
      const cell = el('div', 'dl-cell');
      cell.style.left = x + 'px';
      cell.style.top = y + 'px';
      const info = DAYS[day];
      let shade = null;
      if (info) {
        const img = el('img');
        img.src = (srcFor && srcFor(day, info[0])) || `${mediaBase}/dayline-${info[0]}.png`;
        images.push(img);
        cell.appendChild(img);
        shade = cell.appendChild(el('div', 'dl-shade'));
        cell.appendChild(el('div', 'dl-cloud', CLOUD));
        const mood = cell.appendChild(el('div', 'dl-mood'));
        mood.style.background = MOOD[info[1]];
        if (info[2] > 1) cell.appendChild(el('div', 'dl-count', `+${info[2] - 1}`));
      } else {
        cell.classList.add('dl-empty');
      }
      cell.appendChild(el('div', 'dl-num', String(day)));
      const veil = cell.appendChild(el('div', 'dl-veil'));
      card.appendChild(cell);
      cells[day] = { el: cell, shade, veil, x, y };
    }
    root.appendChild(card);

    const loaded = Promise.all(images.map((img) => img.decode().catch(() => {})));
    return { card, cells, loaded, W, H, CELL };
  }

  // Shared motion helpers: everything is a pure function of time.
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const smoothstep = (a, b, v) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };
  const easeInOutCubic = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  function spring(x, w = 16, z = 0.72) {
    if (x <= 0) return 0;
    const wd = w * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * x) * (Math.cos(wd * x) + (z * w / wd) * Math.sin(wd * x));
  }

  window.DaylineCal = { build, MOOD, CELL, W, H };
  window.Motion = { clamp, lerp, smoothstep, easeInOutCubic, spring };
})();

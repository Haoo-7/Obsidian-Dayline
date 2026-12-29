// Dayline month calendar redrawn for the film. World units are CSS px at camera scale 1.
// Data mirrors showcase/Dayline Demo/Daily (July 2026, week starts Monday).
// Grown from previews/calendar.js: adds a weather slot above the grid and a standalone cell builder.
(function () {
  const MOOD = { 2: '#ee6a54', 1: '#f0b34f', 0: '#55b6c9', '-1': '#4d6fb8', '-2': '#7652c7' };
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
  const H = GRID_Y + 5 * CELL + 4 * GAP + PAD;      // 850 with the weather slot closed
  const SLOT_Y = 106;                               // the slot opens between header and weekday row

  // Each day's weather badge, read off the user's phone screenshot (source/ref-mobile-2.png).
  const WX = { 1: 'drizzle', 5: 'drizzle', 10: 'drizzle', 11: 'drizzle', 12: 'cloud' };
  const wxOf = (day) => WX[day] || 'rain';
  // Bright ink: every badge here sits on a photo under a dark overlay (styles.css, .cal-has-image).
  const WX_INK = { sun: '#FBBF24', 'cloud-sun': '#94A3B8', cloud: '#94A3B8', fog: '#94A3B8', drizzle: '#7DD3FC', rain: '#60A5FA', snow: '#A5F3FC', storm: '#FDBA74' };
  const CHEVRON = (dir) => `<svg viewBox="0 0 24 24" width="26" height="26"><path d="${dir < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'}" fill="none" stroke="#3A3F47" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  const CSS = `
  .dl-card{position:absolute;left:0;top:0;width:${W}px;height:${H}px;background:#FBFBFA;border-radius:30px;
    box-shadow:0 0 0 1px #E3E6E2,0 1px 0 rgba(23,25,30,.04),0 30px 80px rgba(23,25,30,.12)}
  /* The edge is a shadow, not a border: a border would shift every cell by 1px, which the camera magnifies 15x. */
  .dl-head{position:absolute;left:${PAD}px;right:${PAD}px;top:${PAD}px;height:56px;display:flex;gap:12px}
  .dl-btn{width:56px;height:56px;border-radius:14px;background:#ECEEEB;display:flex;align-items:center;justify-content:center}
  .dl-title{flex:1;height:56px;border-radius:14px;background:#ECEEEB;display:flex;align-items:center;justify-content:center;
    font-size:26px;font-weight:700;color:#17191E;letter-spacing:.5px}
  .dl-slot{position:absolute;left:${PAD}px;right:${PAD}px;top:${SLOT_Y}px;height:0;overflow:hidden}
  .dl-body{position:absolute;left:0;top:0;width:${W}px}
  .dl-week{position:absolute;left:${PAD}px;top:112px;width:${7 * CELL + 6 * GAP}px;height:30px;display:grid;
    grid-template-columns:repeat(7,1fr);column-gap:${GAP}px;text-align:center;font-size:19px;font-weight:500;color:#8A9097;line-height:30px}
  .dl-cell{position:absolute;width:${CELL}px;height:${CELL}px;border-radius:15px;overflow:hidden;background:#EDEFEC}
  .dl-cell img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
  .dl-shade{position:absolute;inset:0;background:#000;opacity:.35}
  .dl-num{position:absolute;left:13px;top:11px;font-size:30px;font-weight:700;line-height:1;color:#fff;
    text-shadow:0 1px 4px rgba(0,0,0,.55);font-variant-numeric:tabular-nums}
  .dl-empty .dl-num{color:#A3A8AE;text-shadow:none;font-weight:600}
  .dl-wx{position:absolute;right:6px;top:6px;width:36px;height:36px;
    filter:drop-shadow(0 0 2.6px rgba(0,0,0,.9)) drop-shadow(0 0 5px rgba(0,0,0,.65))}
  .dl-wx svg{display:block;width:100%;height:100%}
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
  function injectCss() {
    if (document.getElementById('dl-css')) return;
    const style = el('style');
    style.id = 'dl-css';
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  // One day cell with its photo, shade, Lucide weather badge, mood dot, +n badge and number. Returns its parts.
  function makeCell(day, src) {
    const cell = el('div', 'dl-cell');
    const info = DAYS[day];
    const parts = { el: cell, img: null, shade: null, mood: null };
    if (info) {
      parts.img = cell.appendChild(el('img'));
      parts.img.src = src;
      parts.shade = cell.appendChild(el('div', 'dl-shade'));
      parts.wx = cell.appendChild(el('div', 'dl-wx', Icons.badge[wxOf(day)]));
      parts.wx.style.color = WX_INK[wxOf(day)];
      parts.mood = cell.appendChild(el('div', 'dl-mood'));
      parts.mood.style.background = MOOD[info[1]];
      if (info[2] > 1) cell.appendChild(el('div', 'dl-count', `+${info[2] - 1}`));
    } else {
      cell.classList.add('dl-empty');
    }
    parts.num = cell.appendChild(el('div', 'dl-num', String(day)));
    parts.veil = cell.appendChild(el('div', 'dl-veil'));
    return parts;
  }

  // srcFor(day, cover) may return a sharper file for cells the camera flies into.
  function build(root, { mediaBase, srcFor }) {
    injectCss();
    const card = el('div', 'dl-card');
    card.appendChild(el('div', 'dl-head',
      `<div class="dl-btn">${CHEVRON(-1)}</div><div class="dl-title">2026年7月</div><div class="dl-btn">${CHEVRON(1)}</div>`));
    const slot = card.appendChild(el('div', 'dl-slot'));
    const body = card.appendChild(el('div', 'dl-body'));
    body.appendChild(el('div', 'dl-week', '一二三四五六日'.split('').map((d) => `<span>${d}</span>`).join('')));

    const cells = {};
    const images = [];
    for (let day = 1; day <= DAY_COUNT; day++) {
      const index = day + FIRST_COL - 1;
      const x = PAD + (index % 7) * (CELL + GAP);
      const y = GRID_Y + Math.floor(index / 7) * (CELL + GAP);
      const info = DAYS[day];
      const src = info ? (srcFor && srcFor(day, info[0])) || `${mediaBase}/dayline-${info[0]}.png` : null;
      const parts = makeCell(day, src);
      if (parts.img) images.push(parts.img);
      parts.el.style.left = x + 'px';
      parts.el.style.top = y + 'px';
      body.appendChild(parts.el);
      cells[day] = Object.assign(parts, { x, y, score: info ? info[1] : null });
    }
    root.appendChild(card);

    // Opening the weather slot pushes the weekday row and grid down; world positions follow.
    let slotH = 0;
    function setSlot(h) {
      slotH = h;
      slot.style.height = h + 'px';
      body.style.transform = `translateY(${h}px)`;
      card.style.height = H + h + 'px';
    }
    const cellY = (day) => cells[day].y + slotH;

    const loaded = Promise.all(images.map((img) => img.decode().catch(() => {})));
    return { card, slot, cells, loaded, setSlot, cellY, W, H, CELL, PAD, SLOT_Y };
  }

  window.DaylineCal = { build, makeCell, injectCss, MOOD, DAYS, CELL, W, H, wxOf, WX_INK };
})();

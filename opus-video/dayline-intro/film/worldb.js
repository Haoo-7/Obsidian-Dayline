// World B extras: weather card + 去年今日 (shot 5) and the mood chart (shot 4). The timeline pane is timeline.js.
// Everything is placed in world units next to the calendar card built by calendar.js.
(function () {
  // Lucide refresh-cw and pencil: the card's buttons use Obsidian's setIcon with these names.
  const REFRESH = '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="#A3A8AE" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>';
  const PEN = '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="#A3A8AE" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/></svg>';
  const CHEV = '<svg viewBox="0 0 24 24" width="28" height="28"><path d="M9 5l7 7-7 7" fill="none" stroke="#A3A8AE" stroke-width="2.4" stroke-linecap="round"/></svg>';
  // 去年今日 is demo content: the showcase vault has no earlier years, so these memories are illustrative.
  const MEMORIES = [
    ['1年前 · 2025', '01-tide', 'Same Shore / 同一片海', '又回到这片海边。'],
    ['2年前 · 2024', '02-field', 'Field Day / 原野', '风很大，草很软。'],
    ['3年前 · 2023', '05-night', 'Night Walk / 夜行', '第一次看清银河。'],
  ];
  const LEVELS = [2, 1, 0, -1, -2];
  const LABEL = { 2: '很好', 1: '较好', 0: '平稳', '-1': '较低', '-2': '很低' };

  function el(parent, cls, html, tag = 'div') {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (html) node.innerHTML = html;
    parent.appendChild(node);
    return node;
  }

  function build(world, cal, { mediaBase }) {
    const img = (cover) => `${mediaBase}/dayline-${cover}.png`;
    const images = [];

    // ---- Weather card + 去年今日 strip, inside the calendar's weather slot (slot height 352).
    const wx = el(cal.slot, 'wx');
    // The card uses the plugin's colour weather set (icons/rain.svg), not the Lucide badge.
    const wxMain = el(wx, 'wx-main', `<img class="wx-icon" src="${Icons.card.rain}"><div class="wx-temp">最高 31°C</div><div class="wx-pen">${PEN}</div>
      <div class="wx-loc">Northstar Cove</div><div class="wx-detail">体感 39°C · 湿度 97%</div><div class="wx-refresh">${REFRESH}</div>`);
    images.push(wxMain.querySelector('img'));
    const rule = el(wx, 'wx-rule');
    const strip = el(wx, 'otd-strip', `<img src="${img('01-tide')}"><b>去年今日</b><span>1年前 · 7月18日</span>${CHEV}`);
    images.push(strip.querySelector('img'));

    // ---- 去年今日 photo wall: a panel that blooms out of the strip, over the grid.
    const panel = el(world, 'otd-panel');
    const inner = el(panel, 'otd-inner', '<div class="otd-head"><b>去年今日</b><span>‹ 7月18日 ›</span></div>');
    const cards = MEMORIES.map(([meta, cover, title, excerpt], i) => {
      const card = el(inner, 'otd-card', `<div class="meta">${meta}</div><img src="${img(cover)}"><div class="t">${title}</div><div class="x">${excerpt}</div>`);
      card.style.left = 32 + i * 280 + 'px';
      images.push(card.querySelector('img'));
      return card;
    });

    // ---- Mood chart card under the calendar. Plot is in world units.
    const CH = { x: 0, y: 1000, w: 1000, h: 520 };
    const LEVEL_Y = (score) => CH.y + 298 + -score * 52;         // 很好 at 194 … 很低 at 402 (card-local)
    const DAY_X = (i) => CH.x + 300 + i * 100;                   // 15 … 21
    const chart = el(world, 'chart', '<div class="chart-title">近 7 天心情</div><div class="chart-date">7月15日 – 7月21日</div>');
    chart.style.left = CH.x + 'px';
    chart.style.top = CH.y + 'px';
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', CH.w);
    svg.setAttribute('height', CH.h);
    chart.appendChild(svg);
    const guides = LEVELS.map((s) => {
      const line = document.createElementNS(NS, 'line');
      line.setAttribute('x1', 250); line.setAttribute('x2', 940);
      line.setAttribute('y1', LEVEL_Y(s) - CH.y); line.setAttribute('y2', LEVEL_Y(s) - CH.y);
      line.setAttribute('stroke', '#E3E6E2'); line.setAttribute('stroke-width', 2); line.setAttribute('stroke-dasharray', '6 8');
      svg.appendChild(line);
      return line;
    });
    const poly = document.createElementNS(NS, 'polyline');
    poly.setAttribute('fill', 'none'); poly.setAttribute('stroke', '#9AA0A8'); poly.setAttribute('stroke-width', 4);
    poly.setAttribute('stroke-linejoin', 'round'); poly.setAttribute('stroke-linecap', 'round');
    svg.appendChild(poly);

    // Mood dots live in world space so they can fly between the calendar and the chart.
    const scaleDots = LEVELS.map((s) => {
      const dot = el(world, 'mood-dot');
      dot.style.background = DaylineCal.MOOD[s];
      const label = el(world, 'mood-label', LABEL[s]);
      return { s, dot, label };
    });
    const popDot = el(world, 'mood-dot');
    popDot.style.background = DaylineCal.MOOD[2];
    const days = [15, 16, 17, 18, 19, 20, 21].map((day, i) => {
      const dot = el(world, 'mood-dot');
      dot.style.background = DaylineCal.MOOD[cal.cells[day].score];
      const label = el(world, 'day-label', `${day}`);
      return { day, i, dot, label, score: cal.cells[day].score };
    });

    const loaded = Promise.all(images.map((i) => i.decode().catch(() => {})));
    return { wx, wxMain, rule, strip, panel, inner, cards, chart, CH, LEVEL_Y, DAY_X, guides, poly, scaleDots, popDot, days, loaded };
  }

  window.WorldB = { build, LEVELS };
})();

// Shot 6: Dayline's journal timeline pane, redrawn at video scale in world B.
// Cards follow the current timeline layout (weekday / day / mood dot | title, 收藏, excerpt, 更新于, cover).
// Search "Loop" matches 5, 19, 21 (case-insensitive, in the demo notes' text); mood 很好 then leaves only 21.
(function () {
  const { clamp, spring } = Film;
  const TL = { x: 2600, y: -90, w: 760, h: 1100 };
  const LIST_Y = 510;
  const FUNNEL = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M3 5h18l-7 8v6l-4 2v-8z" fill="none" stroke="#7B61FF" stroke-width="2" stroke-linejoin="round"/></svg>';
  const CAL = '<svg width="20" height="20" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3" fill="none" stroke="#8A9097" stroke-width="2"/><path d="M3 10h18M8 3v4M16 3v4" stroke="#8A9097" stroke-width="2"/></svg>';
  // day, weekday, mood, favorite, cover, extra media, title, excerpt, updated
  const ENTRIES = [
    [21, '周二', 2, true, '03-table', 0, 'Close the Loop / 收束回路', 'Close the Loop / 收束回路 The public sample ends with a clear surface:', '2026年7月21日 22:10'],
    [20, '周一', 2, true, '02-field', 0, 'The Long View / 长线视野', 'The Long View / 长线视野 The long view is made from small records.', '2026年7月20日 21:36'],
    [19, '周日', 1, false, '01-tide', 0, 'Open Loop / 开放回路', 'Open Loop / 开放回路 An open loop is not a failure to finish.', '2026年7月19日 22:48'],
    [18, '周六', 2, false, '06-water', 1, 'Low Tide / 低潮线', 'Low Tide / 低潮线 The small rhythm is still there.', '2026年7月18日 23:05'],
    [17, '周五', -1, false, '05-night', 0, 'Late Signal / 夜间信号', 'Late Signal / 夜间信号 The late signal is softer than the morning one.', '2026年7月17日 23:41'],
    [16, '周四', 1, false, '04-garden', 0, 'Green Interval / 绿色间隙', 'Green Interval / 绿色间隙 The green interval gives the week a pause.', '2026年7月16日 21:02'],
    [15, '周三', 0, false, '03-table', 0, 'Working Surface / 工作台', 'Working Surface / 工作台 The work is easier to shape when the surface is clear.', '2026年7月15日 20:27'],
    [5, '周日', 1, false, '05-night', 1, 'Night Pass / 夜间通行证', 'Night Pass / 夜间通行证 The sky kept the project open a little longer.', '2026年7月5日 22:14'],
  ];
  const TYPED = [49.0, 49.15, 49.3, 49.45];                 // one letter of "Loop" per keystroke
  const SEARCH_AT = 50.05, MOOD_AT = 51.8;
  const MENU = ['全部心情', '很好', '较好', '平稳', '较低', '很低'];

  function el(parent, cls, html) {
    const node = document.createElement('div');
    node.className = cls;
    if (html) node.innerHTML = html;
    parent.appendChild(node);
    return node;
  }

  function build(world, { mediaBase }) {
    const MOOD = DaylineCal.MOOD;
    const pane = el(world, 'tl-pane');
    Object.assign(pane.style, { left: TL.x + 'px', top: TL.y + 'px', width: TL.w + 'px', height: TL.h + 'px' });
    el(pane, 'tl-head', '日记时间线');
    const input = el(pane, 'tl-input', '<span class="ph">搜索日记</span><span class="q"></span><i></i>');
    el(pane, 'tl-fbtn', FUNNEL);
    const panel = el(pane, 'tl-panel');
    const sel = (x, y, html) => { const s = el(panel, 'tl-sel', html); s.style.left = x + 'px'; s.style.top = y + 'px'; return s; };
    sel(16, 16, `${CAL}<span>年 / 月 / 日</span>`); sel(356, 16, `${CAL}<span>年 / 月 / 日</span>`);
    sel(16, 78, '全部来源'); const moodSel = sel(356, 78, '全部心情');
    sel(16, 140, '全部媒体'); sel(356, 140, '全部位置');
    sel(16, 202, '全部标签');
    el(panel, 'tl-fav', '<b></b>仅收藏<span>×</span>');
    el(pane, 'tl-month', '2026年7月');
    const list = el(pane, 'tl-list');
    const cards = ENTRIES.map(([day, wd, mood, fav, cover, extra, title, excerpt, updated]) => {
      const h = fav ? 190 : 172;
      const card = el(list, 'tl-card', `<div class="wd">${wd}</div><div class="dd">${day}</div><i style="background:${MOOD[mood]}"></i>
        <div class="tt">${title}</div>${fav ? '<div class="fv">收藏</div>' : ''}<div class="ex${fav ? ' f' : ''}">${excerpt}</div>
        <div class="up">更新于 ${updated}</div><img src="${mediaBase}/dayline-${cover}.png">${extra ? `<b>+${extra}</b>` : ''}`);
      card.style.height = h + 'px';
      return { day, h, card, img: card.querySelector('img') };
    });
    const menu = el(pane, 'tl-menu', MENU.map((m, i) => `<div>${i ? `<i style="background:${MOOD[[0, 2, 1, 0, -1, -2][i]]}"></i>` : ''}${m}</div>`).join(''));
    const items = [...menu.children];
    const loaded = Promise.all(cards.map((c) => c.img.decode().catch(() => {})));
    return { pane, input, q: input.querySelector('.q'), ph: input.querySelector('.ph'), caret: input.querySelector('i'), moodSel, cards, menu, items, loaded };
  }

  // Pane-local points the pointer visits, and its schedule.
  const SPOTS = { start: [620, 960], search: [342, 116], aside: [430, 160], mood: [550, 263], good: [550, 362] };
  const PATH = [[47.9, 'start'], [48.5, 'search'], [49.6, 'search'], [50.2, 'aside'], [50.95, 'mood'], [51.25, 'mood'], [51.6, 'good'], [52.4, 'good']];
  const CLICKS = [48.6, 51.0, 51.7];

  function render(tl, t) {
    const n = TYPED.filter((k) => t >= k).length;
    tl.q.textContent = 'Loop'.slice(0, n);
    tl.ph.style.display = n ? 'none' : '';
    const focus = t > 48.65 && t < 51.0;
    tl.input.classList.toggle('on', focus);
    tl.caret.style.opacity = focus && (n < 4 || Math.floor((t - 48.65) * 2.4) % 2 === 0) ? 1 : 0;
    const picked = t >= 51.75;
    tl.moodSel.innerHTML = picked ? `<i style="background:${DaylineCal.MOOD[2]}"></i>很好` : '全部心情';
    tl.moodSel.classList.toggle('on', t > 51.0 && t < 51.75);
    const open = t > 51.05 && t < 51.75;
    tl.menu.style.display = open ? '' : 'none';
    if (open) {
      const k = spring(t - 51.05, 22, 0.8);
      tl.menu.style.opacity = clamp(k * 2);
      tl.menu.style.transform = `translateY(${(1 - k) * -10}px)`;
      tl.items.forEach((item, i) => item.classList.toggle('hl', i === 1 && t > 51.45));
    }
    const sk = (i) => spring(t - (SEARCH_AT + i * 0.04), 14, 0.85), mk = spring(t - MOOD_AT, 14, 0.85);
    let y = LIST_Y;
    tl.cards.forEach(({ day, h, card }, i) => {
      let p = 1;
      if (![21, 19, 5].includes(day)) p = 1 - sk(i);
      if (day === 19) p = 1 - mk;
      if (day === 5) p = sk(i) * (1 - mk);
      p = clamp(p);
      card.style.top = y + 'px';
      card.style.opacity = clamp(p * 1.6 - 0.4);
      card.style.transform = `translateX(${(1 - p) * 24}px) scaleY(${0.6 + 0.4 * p})`;
      card.style.display = p > 0.01 ? '' : 'none';
      y += h * p;
    });
  }
  const spot = (name) => [TL.x + SPOTS[name][0], TL.y + SPOTS[name][1]];
  const cursorPlan = () => ({ pts: PATH.map(([t, name]) => ({ t, w: spot(name) })), clicks: CLICKS });
  const CARD21 = [TL.x + 32 + 348, TL.y + LIST_Y + 95];

  window.Timeline = { build, render, cursorPlan, TL, CARD21 };
})();

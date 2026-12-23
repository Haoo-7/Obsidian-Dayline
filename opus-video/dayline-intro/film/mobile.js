// Shot 7: Dayline on a phone, redrawn from the user's iPhone screenshots (source/ref-mobile-*.png).
// Design units = screenshot px ÷ 1.27 (a 728-wide layout), scaled into the phone screen.
(function () {
  const { clamp, lerp, smoothstep, easeInOutCubic, spring } = Film;
  const S = 402 / 728;                                        // design → phone screen px
  const CAL_ICON = (c) => `<svg width="34" height="34" viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="3" fill="none" stroke="${c}" stroke-width="1.8"/><path d="M3.5 9.5h17M8 3v4M16 3v4" stroke="${c}" stroke-width="1.8" stroke-linecap="round"/><g fill="${c}"><circle cx="8.5" cy="13" r="1"/><circle cx="12" cy="13" r="1"/><circle cx="15.5" cy="13" r="1"/><circle cx="8.5" cy="16.5" r="1"/><circle cx="12" cy="16.5" r="1"/></g></svg>`;
  const LIST_ICON = (c) => `<svg width="34" height="34" viewBox="0 0 24 24"><g stroke="${c}" stroke-width="1.8" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" stroke-width="2.6"/></g></svg>`;
  // Lucide pencil (manual temperature) and refresh-cw, as on the real weather card.
  const PEN = '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#8A9097" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/></svg>';
  const REFRESH = '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#8A9097" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>';
  const CHEV = (d) => `<svg width="30" height="30" viewBox="0 0 24 24"><path d="${d > 0 ? 'M9 5l7 7-7 7' : 'M15 5l-7 7 7 7'}" fill="none" stroke="#17191E" stroke-width="2.2" stroke-linecap="round"/></svg>`;
  const STATUS = '<svg width="150" height="24" viewBox="0 0 150 24"><g fill="#111"><rect x="0" y="14" width="5" height="8" rx="1.5"/><rect x="8" y="10" width="5" height="12" rx="1.5"/><rect x="16" y="6" width="5" height="16" rx="1.5"/><rect x="24" y="2" width="5" height="20" rx="1.5" opacity=".3"/>'
    + '<path d="M54 9a15 15 0 0 1 22 0l-3 3a11 11 0 0 0-16 0zM59 14a8 8 0 0 1 12 0l-6 6z"/><rect x="96" y="3" width="40" height="18" rx="6" fill="none" stroke="#111" stroke-width="2" opacity=".4"/><rect x="99" y="6" width="26" height="12" rx="3.5" fill="#34C759"/><rect x="138" y="9" width="3" height="6" rx="1.5" opacity=".4"/></g></svg>';
  // Mobile timeline rows: day, weekday, mood, favorite, cover, extra, title, excerpt lines, updated
  const ROWS = [
    [21, '周二', 2, true, '03-table', 0, 'Close the Loop / 收束回路', ['Close the Loop / 收束回路 The public', 'sample ends with a clear surface:', 'enough detail to understand the week,…'], '2026年7月21日 22:10'],
    [20, '周一', 2, true, '02-field', 0, 'The Long View / 长线视野', ['The Long View / 长线视野 The long', 'view is made from small records. Today', 'the direction feels sturdy enough to…'], '2026年7月20日 21:36'],
    [19, '周日', 1, false, '01-tide', 0, 'Open Loop / 开放回路', ['Open Loop / 开放回路 An open loop is', 'not a failure to finish. It is a deliberate', 'place to return with better questions.'], '2026年7月19日 22:48'],
    [18, '周六', 2, false, '06-water', 1, 'Low Tide / 低潮线', ['Low Tide / 低潮线 The small rhythm is', 'still there. An image and a tiny audio', 'marker make the quiet part of the week…'], '2026年7月18日 23:05'],
    [17, '周五', -1, false, '05-night', 0, 'Late Signal / 夜间信号', ['Late Signal / 夜间信号 The late signal', 'is softer than the morning one. It still', 'counts, especially when the day needs…'], '2026年7月17日 23:41'],
  ];
  const GRID = { x: 16, y: 708, step: 100, cell: 96 };

  function el(parent, cls, html) {
    const node = document.createElement('div');
    node.className = cls;
    if (html) node.innerHTML = html;
    parent.appendChild(node);
    return node;
  }
  const at = (node, x, y, w, h) => Object.assign(node.style, { left: x + 'px', top: y + 'px', ...(w ? { width: w + 'px' } : {}), ...(h ? { height: h + 'px' } : {}) });

  // A phone calendar cell (96 design units). Used in the phone and, scaled up, as shot 8's flip front.
  function makeCell(parent, day, mediaBase, srcFor) {
    const info = DaylineCal.DAYS[day];
    const cell = el(parent, 'mc' + (info ? '' : ' empty'));
    let img = null;
    if (info) {
      img = document.createElement('img');
      img.src = (srcFor && srcFor(day)) || `${mediaBase}/dayline-${info[0]}.png`;
      cell.appendChild(img);
      el(cell, 'sh');
      const kind = DaylineCal.wxOf(day);
      el(cell, 'rn', Icons.badge[kind]).style.color = DaylineCal.WX_INK[kind];
      el(cell, 'md').style.background = DaylineCal.MOOD[info[1]];
    }
    const fill = el(cell, 'fill');
    const num = el(cell, 'n', String(day));
    return { cell, img, fill, num };
  }

  function build(host, { mediaBase, hdSrc }) {
    const phone = el(host, 'm-phone');
    const bezel = el(phone, 'm-bezel');
    const screen = el(phone, 'm-screen');
    const ui = el(screen, 'm-ui');
    ui.style.transform = `scale(${S})`;
    const chrome = el(ui, 'm-chrome', `<div class="m-time">9:41</div><div class="m-stat">${STATUS}</div><div class="m-rule"></div>`);
    const bCal = el(chrome, 'm-mode'), bList = el(chrome, 'm-mode');
    at(bCal, 492, 100, 84, 84); at(bList, 584, 100, 84, 84);
    const images = [];

    // Calendar view.
    const cal = el(ui, 'm-view');
    cal.innerHTML = `<div class="m-btn" style="left:16px;top:206px">${CHEV(-1)}</div><div class="m-month">2026年7月</div>
      <div class="m-btn" style="left:510px;top:206px">${CHEV(1)}</div><div class="m-btn" style="left:600px;top:206px">${CAL_ICON('#17191E')}</div>
      <div class="m-wx"><img class="ic" src="${Icons.card.rain}"><b>最高 31°C</b><span class="pen">${PEN}</span><span class="rf">${REFRESH}</span><span class="loc">天气位置: Northstar Cove</span><span class="dt">体感 39°C · 湿度 97%</span>
      <div class="rule"></div><img src="${mediaBase}/dayline-01-tide.png"><b class="otd">去年今日</b><span class="otm">1年前 · 7月18日</span></div>
      <div class="m-week">${'一二三四五六日'.split('').map((d) => `<span>${d}</span>`).join('')}</div>`;
    images.push(...cal.querySelectorAll('.m-wx img'));
    const cells = {};
    for (let day = 1; day <= 31; day++) {
      const idx = day + 1, x = GRID.x + (idx % 7) * GRID.step, y = GRID.y + Math.floor(idx / 7) * GRID.step;
      const parts = makeCell(day === 18 ? ui : cal, day, mediaBase, (d) => (d === 18 ? hdSrc : null));
      at(parts.cell, x, y);
      if (parts.img) images.push(parts.img);
      cells[day] = Object.assign(parts, { x, y });
    }
    cells[18].cell.classList.add('hero');
    // 07-24 was created in shot 3, so on the phone it is already a written day.
    cells[24].fill.style.opacity = 1;
    cells[24].num.style.color = '#fff';
    cells[24].num.style.textShadow = 'none';

    // Timeline view.
    const list = el(ui, 'm-view');
    const scroll = el(list, 'm-scroll', '<div class="m-mh">2026年7月</div>');
    let y = 316;
    ROWS.forEach(([day, wd, mood, fav, cover, extra, title, lines, updated]) => {
      const row = el(scroll, 'm-row', `<div class="wd">${wd}</div><div class="dd">${day}</div><i style="background:${DaylineCal.MOOD[mood]}"></i>
        <div class="tt">${title}</div>${fav ? '<div class="fv">收藏</div>' : ''}
        <div class="ex" style="top:${fav ? 80 : 44}px">${lines.join('<br>')}</div><div class="up" style="top:${fav ? 196 : 160}px">更新于 ${updated}</div>
        <img src="${mediaBase}/dayline-${cover}.png">${extra ? `<b>+${extra}</b>` : ''}`);
      at(row, 0, y);
      images.push(row.querySelector('img'));
      y += fav ? 298 : 262;
    });

    const pill = el(ui, 'm-pill', '<span class="ic"></span><b></b><span class="ud">⌃<br>⌄</span>');
    const touch = el(ui, 'm-touch');
    const island = el(phone, 'm-island');
    const loaded = Promise.all(images.map((i) => i.decode().catch(() => {})));
    return { phone, bezel, screen, ui, chrome, bCal, bList, cal, list, scroll, cells, pill, touch, island, loaded };
  }

  // Phone timeline (shot 7): calendar → tap list → scroll → tap calendar → tap 18 → zoom into the flip square.
  function render(m, t, SQ) {
    const k = spring(t - 57.4, 12, 0.8);
    const zoom = easeInOutCubic(clamp((t - 63.9) / 1.0));
    const on = k > 0.002 && t < 64.9;
    m.phone.style.display = on ? '' : 'none';
    if (!on) return false;
    const c18 = m.cells[18], cx = 14 + (c18.x + 48) * S, cy = 14 + (c18.y + 48) * S;   // cell centre in phone px
    // The phone floats centred near (1250, 540); from 63.9 the camera rides cell 18 into the flip square.
    const centre = (tt) => [1250 + 30 * Math.sin((tt - 57.4) * 0.5), 540 - (tt - 57.4)];
    let s = 0.7 + 0.3 * k, rot = (1 - k) * -8;
    let [px, py] = centre(t);
    let tx = px - 215 * s, ty = py - 440 * s;
    if (zoom > 0) {
      const [qx, qy] = centre(63.9);                          // spring has settled: s = 1, rot = 0
      const z0 = [qx - 215 + cx, qy - 440 + cy];
      s = Math.exp(lerp(0, Math.log(560 / (96 * S)), zoom)); rot = 0;
      const gx = lerp(z0[0], SQ.x + SQ.w / 2, zoom), gy = lerp(z0[1], SQ.y + SQ.h / 2, zoom);
      tx = gx - cx * s; ty = gy - cy * s;
    }
    m.phone.style.transform = `translate(${tx}px, ${ty}px) rotate(${rot}deg) scale(${s})`;
    m.phone.style.opacity = clamp(k * 1.5);
    const fade = 1 - smoothstep(0, 0.6, zoom);
    m.bezel.style.opacity = m.island.style.opacity = fade;
    m.screen.style.background = `rgba(255,255,255,${fade})`;

    // Views: calendar, then the timeline, then back to the calendar.
    const toList = smoothstep(58.65, 58.95, t), toCal = smoothstep(61.95, 62.25, t);
    const listK = toList * (1 - toCal);
    m.cal.style.opacity = (1 - listK) * fade;
    m.cal.style.transform = `translateX(${-40 * listK}px)`;
    m.list.style.opacity = listK;
    m.list.style.transform = `translateX(${40 * (1 - listK)}px)`;
    m.list.style.display = listK > 0.001 ? '' : 'none';
    m.cells[18].cell.style.opacity = 1 - listK;
    m.chrome.style.opacity = m.pill.style.opacity = fade;
    m.scroll.style.transform = `translateY(${-560 * easeInOutCubic(clamp((t - 59.2) / 2.2))}px)`;
    const isList = listK > 0.5;
    m.bCal.innerHTML = CAL_ICON(isList ? '#17191E' : '#7B61FF');
    m.bList.innerHTML = LIST_ICON(isList ? '#7B61FF' : '#17191E');
    m.bCal.classList.toggle('on', !isList);
    m.bList.classList.toggle('on', isList);
    m.pill.querySelector('.ic').innerHTML = isList ? LIST_ICON('#17191E') : CAL_ICON('#17191E');
    m.pill.querySelector('b').textContent = isList ? '日记时间线' : '日历';

    // Touches: a soft grey dot that swells and fades; the tapped cell dips.
    const hit = [[58.6, 626, 142], [61.9, 534, 142], [63.75, c18.x + 48, c18.y + 48]].find(([t0]) => t >= t0 && t - t0 < 0.45);
    m.touch.style.display = hit ? '' : 'none';
    if (hit) {
      const p = (t - hit[0]) / 0.45;
      m.touch.style.transform = `translate(${hit[1] - 40}px, ${hit[2] - 40}px) scale(${0.6 + 0.5 * p})`;
      m.touch.style.opacity = 0.5 * (1 - p);
    }
    c18.cell.style.transform = `scale(${1 - 0.05 * Math.sin(Math.PI * clamp((t - 63.7) / 0.25))})`;
    return true;
  }

  window.Mobile = { build, render, makeCell, S };
})();

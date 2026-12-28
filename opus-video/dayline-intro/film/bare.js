// World A: Obsidian without Dayline, default light theme. Ported from previews/opening.js (shot 0)
// and reused by shot 8, where the same window comes back to prove nothing was moved.
(function () {
  const COL = 700, EMBED_Y = 394, BOX_H = COL / 1.5;
  const NOTE = [
    [100, 'mono', '---'], [124, 'mono', 'title: Low Tide / 低潮线'], [148, 'mono', 'date: 2026-07-18'],
    [172, 'mono', 'mood: 2'], [196, 'mono', 'location: Northstar Cove'], [220, 'mono', '---'],
    [262, 'h1', '<span class="dim"># </span>Low Tide / 低潮线'],
    [322, '', 'The small rhythm is still there. An image and a tiny audio marker'],
    [346, '', 'make the quiet part of the week visible.'],
  ];
  const link = (path) => `<span class="dim">![[</span><span class="lnk">${path}</span><span class="dim">]]</span>`;

  function build(root, { waterSrc }) {
    const win = document.createElement('div');
    win.className = 'win';
    win.innerHTML = `
      <div class="bar"><span class="light" style="left:16px;background:#FF5F57"></span><span class="light" style="left:36px;background:#FEBC2E"></span><span class="light" style="left:56px;background:#28C840"></span></div>
      <div class="ribbon"></div><div class="side"></div>
      <div class="edit"><div class="tab">2026-07-18</div><div class="crumb">Dayline Demo / Daily / 2026-07-18</div></div>`;
    root.appendChild(win);
    const ribbon = win.querySelector('.ribbon'), side = win.querySelector('.side'), edit = win.querySelector('.edit');
    for (let i = 0; i < 6; i++) ribbon.insertAdjacentHTML('beforeend', `<i style="top:${16 + i * 40}px"></i>`);
    for (let i = 0; i < 4; i++) side.insertAdjacentHTML('beforeend', `<i style="left:${18 + i * 30}px"></i>`);
    const files = [];
    for (let d = 1; d <= 21; d++) {
      const name = `2026-07-${String(d).padStart(2, '0')}`;
      files.push(name);
      if (d === 5) files.push(`${name}-evening`);
    }
    // 2026-07-24 is the note created in shot 3: hidden in shot 0, listed again in shot 8.
    const rows = [['▾', 'Dayline Demo', 0, 'folder'], ['▾', 'Daily', 1, 'folder'],
      ...files.map((f) => ['', f, 2, f === '2026-07-18' ? 'active' : '']),
      ['', '2026-07-24', 2, 'later'], ['▸', 'Media', 1, 'folder'], ['▸', 'Templates', 0, 'folder']];
    rows.forEach(([caret, label, indent, cls], i) => {
      side.insertAdjacentHTML('beforeend',
        `<div class="row ${cls}" data-i="${i}" style="top:${56 + i * 28}px;padding-left:${10 + indent * 18}px"><span class="caret">${caret}</span>${label}</div>`);
    });
    const later = side.querySelector('.row.later');
    const tail = [...side.querySelectorAll('.row')].filter((r) => Number(r.dataset.i) > Number(later.dataset.i));
    function setLater(on) {
      later.style.display = on ? '' : 'none';
      tail.forEach((r) => { r.style.top = 56 + (Number(r.dataset.i) - (on ? 0 : 1)) * 28 + 'px'; });
    }
    NOTE.forEach(([y, cls, html]) => edit.insertAdjacentHTML('beforeend', `<div class="ln ${cls}" style="top:${y}px">${html}</div>`));
    edit.insertAdjacentHTML('beforeend', `<div class="embed" style="top:${EMBED_Y}px"><img src="${waterSrc}"></div>`);
    edit.insertAdjacentHTML('beforeend', `<div class="ln embed-text" style="top:${EMBED_Y}px">${link('Dayline Demo/Media/dayline-06-water.png')}</div>`);
    edit.insertAdjacentHTML('beforeend', `<div class="ln embed2" style="top:${EMBED_Y + 28}px">${link('Dayline Demo/Media/dayline-06-tone.wav')}</div>`);

    const box = edit.querySelector('.embed'), boxImg = box.querySelector('img');
    const embedText = edit.querySelector('.embed-text'), embed2 = edit.querySelector('.embed2');
    // k = 0: the raw link line; k = 1: the link rendered as a photo.
    function setEmbed(k, textFade) {
      box.style.height = 24 + (BOX_H - 24) * k + 'px';
      box.style.opacity = clamp01(k * 2.5);
      boxImg.style.transform = `scale(${1.06 - 0.06 * k})`;
      embedText.style.opacity = 1 - textFade;
      embed2.style.top = EMBED_Y + 28 + (BOX_H - 24 + 8) * k + 'px';
    }
    const clamp01 = (v) => Math.min(1, Math.max(0, v));
    // World coordinates: the window sits at the origin, the editor starts at (368, 44).
    const BOX_C = [368 + 266 + COL / 2, 44 + EMBED_Y + BOX_H / 2];
    return { win, setEmbed, setLater, BOX_C, COL, BOX_H, loaded: boxImg.decode().catch(() => {}) };
  }

  window.Bare = { build };
})();

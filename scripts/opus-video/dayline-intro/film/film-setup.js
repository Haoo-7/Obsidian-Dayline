// Film setup: worlds, camera keys, captions and overlays. film-render.js draws them from t.
window.ready = false;
const { clamp, lerp, smoothstep, easeInOutCubic, easeOutCubic, easeInCubic, spring, pulse } = Film;
const $ = (id) => document.getElementById(id);
const CUT = 7.5;                                         // world A (bare) → world B (calendar)
const HD_WATER = 'source/media-hd/dayline-06-water.jpg';
const MEDIA = 'source/media';
const root = $('root');
root.style.transform = `scale(${window.innerWidth / 1920})`;   // lets the low-res pass render the same frame

// ---------- World A: the bare Obsidian window (shots 0 and 8) ----------
const worldA = $('worldA'), aWrap = $('aWrap'), aShadow = $('aShadow');
const bare = Bare.build(worldA, { waterSrc: HD_WATER });
const S_FULL = (1.5 * 1945) / bare.COL;                   // embed shown at 2917.5 × 1945 = cell 18 at the cut
const KEYS_A = [
  { F: [208, 330], A: [1352, 540], S: 2.05 },
  { win: [0, 3.7, easeOutCubic], F: [208, 560], A: [1352, 540], S: 2.2 },     // scroll down a wall of file names
  { win: [3.5, 5.2], F: [984, 312], A: [960, 540], S: 1.6 },                   // the note: raw text and a link
  { win: [5.0, 6.4], F: bare.BOX_C, A: [960, 540], S: 1.85 },                  // the link opens into a photo
  { win: [6.2, CUT], F: bare.BOX_C, A: [960, 540], S: S_FULL },                // photo fills the frame, velocity 0
];
const LENS_C = [775.5, 541.6];                            // end-card lens centre on screen
const KEYS_A8 = [
  { F: [785, 250], A: [1300, 540], S: 1.6 },                                    // back face of the flip: crumb, frontmatter, heading
  { win: [66.3, 67.8], F: [800, 500], A: [1290, 540], S: 0.72 },              // pull back: the same window, untouched
  { win: [71.9, 72.9, easeInCubic], F: [800, 500], A: LENS_C, S: 0.09 },       // shrink into the end card's lens
];
const SQ = { x: 1020, y: 260, w: 560, h: 560 };            // flip square on screen

// ---------- World B: the month calendar and everything beside it ----------
const worldB = $('worldB');
const cal = DaylineCal.build(worldB, { mediaBase: MEDIA, srcFor: (day) => (day === 18 ? HD_WATER : null) });
const wb = WorldB.build(worldB, cal, { mediaBase: MEDIA });
const C = cal.CELL, SLOT_H = 352;
const f18 = [cal.cells[18].x + C / 2, cal.cells[18].y + C / 2];
const S0 = 1945 / C;
const PF = [800 + f18[0] * 1.02, (1080 - cal.H * 1.02) / 2 + f18[1] * 1.02];
const KEYS_B = [
  { F: f18, A: [960, 540], S: S0 },
  { win: [CUT, CUT + 0.9], F: f18, A: [960, 540], S: S0 * Math.exp(0.035) },  // slow push on the photo
  { win: [CUT + 0.35, CUT + 4.35], F: f18, A: PF, S: 1.02 },                   // shot 1: pull back to the month
  { win: [11.0, 15.0, (k) => k], F: f18, A: [1621.6, 620.8], S: 1.06 },        // hold drift
  { win: [14.6, 16.2], F: f18, A: [1621.6, 620.8], S: 1.2 },                   // shot 2: push in on cell 18
  { win: [16.0, 22.4, (k) => k], F: f18, A: [1600, 615], S: 1.23 },            // callout drift
  { win: [22.0, 23.0], F: f18, A: [1645, 600], S: 1.25 },                      // shot 3: room for the window
  { win: [23.0, 31.8, (k) => k], F: f18, A: [1640, 590], S: 1.27 },
  { win: [32.0, 33.6], F: [500, 960], A: [1320, 540], S: 0.8 },                // shot 4: week rows + mood chart
  { win: [33.6, 39.4, (k) => k], F: [500, 975], A: [1320, 540], S: 0.82 },
  { win: [39.0, 40.6], F: [500, 400], A: [1290, 420], S: 0.75 },               // shot 5: weather and 去年今日
  { win: [40.6, 47.0, (k) => k], F: [500, 420], A: [1290, 420], S: 0.77 },
  { win: [47.0, 47.9], F: [2980, 460], A: [1320, 540], S: 0.95 },              // shot 6: whip pan to the timeline
  { win: [47.9, 52.0, (k) => k], F: [2980, 460], A: [1320, 540], S: 0.98 },
  { win: [52.0, 56.9], F: Timeline.CARD21, A: [1340, 470], S: 1.12 },         // push in on the one result left
  { win: [57.2, 58.6], F: Timeline.CARD21, A: [1320, 540], S: 0.42 },          // shot 7: the desktop shrinks
];

// ---------- Captions ----------
const CAPTIONS = [
  { in: 0.25, out: 3.7, size: 64, lines: ['在 Obsidian 写日记，', '像住毛坯房。'], sub: '一排日期文件名，哪天开心、拍了什么，<br>都得一篇篇点开才知道。' },
  { in: 11.1, out: 14.6, size: 76, mark: true, lines: ['装修一下，', '每一天都看得见。'], sub: '<b>Dayline</b> · Obsidian 可视化日记插件' },
  { in: 15.3, out: 21.9, tag: '01 · 日历', lines: ['每一天，', '都有一张封面。'], sub: '日记里的图片，<br>自动成为日期格的背景' },
  { in: 23.5, out: 27.3, tag: '02 · 打开', lines: ['点一下，', '打开那天的笔记。'] },
  { in: 28.3, out: 31.6, tag: '02 · 打开', lines: ['空着的日子，', '点一下就新建。'], sub: '按 Daily Notes 模板创建，<br>支持 Templater' },
  { in: 33.0, out: 39.4, tag: '03 · 心情', lines: ['五级心情，', '一眼看出起伏。'], sub: '备注、标签、趋势报告，<br>也能导出 JSON / CSV' },
  { in: 40.5, out: 46.9, tag: '04 · 天气与回忆', size: 60, lines: ['天气和往年的今天，', '都记在这一页。'], sub: '天气来自 Open-Meteo，<br>无需 API Key' },
  { in: 48.0, out: 56.9, tag: '05 · 时间线', lines: ['翻回过去，', '只要一次搜索。'], sub: '按日期、心情、收藏、位置、<br>标签和媒体筛选' },
  { in: 59.5, out: 64.4, tag: '06 · 手机', lines: ['手机上，', '也是同一本日记。'], sub: '桌面端与手机端都支持' },
  { in: 65.4, out: 71.9, tag: '07 · Markdown', lines: ['只装修，', '不拆墙。'], sub: '笔记还是你的 Markdown，<br>不移动、不改写，随时可迁移' },
];
const caps = Film.buildCaptions($('caps'), CAPTIONS, Film.LOGO_SVG);

// ---------- Overlays ----------
const ov = $('overlays');
const LIGHTS = '<span style="left:16px;background:#FF5F57"></span><span style="left:36px;background:#FEBC2E"></span><span style="left:56px;background:#28C840"></span>';
const note = Ui.makeNoteWindow(ov, { waterSrc: HD_WATER });             // shot 3: cells grow into the note window
const modal = Ui.makeModal(ov);
const cursor = Ui.makeCursor($('pointer'));
const tl = Timeline.build(worldB, { mediaBase: MEDIA });                 // shot 6
const mob = Mobile.build(ov, { mediaBase: MEDIA, hdSrc: HD_WATER });      // shot 7
const flip = document.createElement('div');                            // shot 8 front face: the phone's cell 18, close up
flip.id = 'flip';
const flipCell = Mobile.makeCell(flip, 18, MEDIA, () => HD_WATER);
flipCell.cell.style.transform = `scale(${560 / 96})`;
ov.appendChild(flip);
// Cell 24 is empty until shot 3 creates its note; then it fills like any written day without a photo.
const c24 = cal.cells[24];
c24.fill = document.createElement('div');
c24.fill.className = 'dl-fill';
c24.el.insertBefore(c24.fill, c24.num);
const doc = document.createElement('div');                             // shot 8 → 9: the note as a file
doc.className = 'doc';
doc.innerHTML = '<i style="top:34px;width:70px"></i><i style="top:56px;width:96px"></i><i style="top:78px;width:84px"></i><b>.md</b>';
ov.appendChild(doc);
const endLogo = document.createElement('div');                         // shot 9
endLogo.id = 'endLogo';
const piece = (d, fill, rule = '') => `<svg viewBox="0 0 354 225"><g transform="translate(-94 -159)"><path fill="${fill}" ${rule} d="${d}"/></g></svg>`;
endLogo.innerHTML = piece(Film.LOGO_FRAME, '#0D1318') + piece(Film.LOGO_RING, '#0D1318', 'fill-rule="evenodd"') + piece(Film.LOGO_LENS, '#F1694D');
ov.appendChild(endLogo);
const [logoFrame, logoRing, logoLens] = endLogo.querySelectorAll('svg');
const endText = document.createElement('div');
endText.className = 'end-text';
endText.innerHTML = '<div class="end-title">Dayline Journal</div><div class="end-line">在 Obsidian <b>第三方插件市场</b>搜索 Dayline Journal</div><div class="end-url">github.com/Haoo-7/Obsidian-Dayline</div>';
ov.appendChild(endText);
const endParts = [...endText.children];

// ---------- Shot 2 callouts: pills anchored in world units around cell 18 ----------
const PART = { cover: [C / 2, C / 2 - 6], cloud: [C - 24, 24], mood: [21.5, C - 21.5], count: [C - 24, C - 22] };
const RING = { cover: 0, cloud: 29, mood: 17, count: 22 };              // radii at camera scale 1.2
const CALLOUTS = [
  // `at`: pill centre relative to cell 18's centre, in screen px at camera scale 1.2 (from previews/plan-a).
  { text: '封面', day: 18, part: 'cover', at: [160, 159], t0: 15.625 },
  { text: '心情', day: 18, part: 'mood', at: [-170, 159], t0: 16.25, dot: DaylineCal.MOOD[2] },
  { text: '天气', day: 18, part: 'cloud', at: [186, -127], t0: 16.875 },
  { text: '同日多篇', day: 5, part: 'count', at: [-32, -201], t0: 17.5 },
];
const NS = 'http://www.w3.org/2000/svg';
const pills = CALLOUTS.map((c) => {
  const pill = document.createElement('div');
  pill.className = 'pill';
  pill.innerHTML = (c.dot ? `<i style="background:${c.dot}"></i>` : '') + c.text;
  $('pills').appendChild(pill);
  const line = document.createElementNS(NS, 'line');
  line.setAttribute('stroke', '#17191E'); line.setAttribute('stroke-width', '2'); line.setAttribute('stroke-linecap', 'round');
  const dot = document.createElementNS(NS, 'circle');
  $('lines').appendChild(line);
  $('lines').appendChild(dot);
  return { pill, line, dot };
});

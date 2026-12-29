// B 站封面，三种版式（?v=a / b / c），都用片子里的组件拼：毛坯房窗口、月历卡、手机日期格。
// B 站卡片右下角是时长、左下角是播放量，所以底部 150px 不放内容；主体尽量在中间 4:3 区域内。
window.ready = false;
const MEDIA = 'source/media', HD = 'source/media-hd/dayline-06-water.jpg';
const v = new URLSearchParams(location.search).get('v') || 'a';
const host = document.getElementById(v);
host.style.display = 'block';
const waits = [document.fonts.ready];
const ARROW = '<svg width="58" height="58" viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function el(parent, cls, html, style) {
  const node = document.createElement('div');
  if (cls) node.className = cls;
  if (html) node.innerHTML = html;
  if (style) Object.assign(node.style, style);
  parent.appendChild(node);
  return node;
}
const px = (o) => Object.fromEntries(Object.entries(o).map(([k, val]) => [k, typeof val === 'number' ? val + 'px' : val]));

// A · 装修前 / 装修后：左边一列灰色文件名，右边满是照片和心情的月历。
if (v === 'a') {
  el(host, 't', 'Obsidian 日记，<em>告别毛坯房</em>', px({ left: 0, right: 0, top: 54, fontSize: 108, textAlign: 'center' }));
  // Panels run to the bottom edge: B 站 overlays the bottom strip, and only picture sits there.
  const left = el(host, 'clip grey', '', px({ left: 120, top: 250, width: 790, height: 860, background: '#F6F6F6' }));
  const worldA = el(left, 'world');
  const bare = Bare.build(worldA, { waterSrc: HD });
  bare.setEmbed(0, 0); bare.setLater(false);
  worldA.style.transform = 'translate(-70px, -90px) scale(1.7)';
  waits.push(bare.loaded);
  const right = el(host, 'clip', '', px({ left: 1010, top: 250, width: 790, height: 860, background: '#FBFBFA' }));
  const worldB = el(right, 'world');
  const cal = DaylineCal.build(worldB, { mediaBase: MEDIA, srcFor: (d) => (d === 18 ? HD : null) });
  worldB.style.transform = 'translate(-20px, 20px) scale(0.83)';
  waits.push(cal.loaded);
  el(host, 'arrow', ARROW, px({ left: 898, top: 560 }));
  el(host, 'tag', '装修前', px({ left: 156, top: 214, background: '#E6E8E5', color: '#4C525A' }));
  el(host, 'tag', 'Dayline 装修后', px({ left: 1046, top: 214, background: '#F1694D', color: '#fff' }));
}

// B · 月历主视觉：左边大字，右边一张倾斜、出血的月历卡。
if (v === 'b') {
  el(host, 'brand', `${Film.LOGO_SVG}<div>DAYLINE<br><span>Obsidian 可视化日记插件</span></div>`, px({ left: 130, top: 110 }));
  el(host, 't', 'Obsidian 日记', px({ left: 130, top: 330, fontSize: 130 }));
  el(host, 't', '<em>装修</em>一下。', px({ left: 130, top: 490, fontSize: 176 }));
  // ?sub=dayone: name the design's two parents. The Day One icon (user-supplied, source/brand/) is shown
  // small, unaltered and apart from the Dayline logo, as a reference to where the journaling feel comes from.
  const dayone = new URLSearchParams(location.search).get('sub') === 'dayone';
  // The Obsidian icon is the app's own icon.icns (Obsidian 1.14.4), cropped to its visible shape.
  const dIcon = '<img class="ref-icon" src="source/brand/dayone-icon.png" alt="Day One">';
  const oIcon = '<img class="ref-icon own-shape" src="source/brand/obsidian-icon.png" alt="Obsidian">';
  const sub = dayone
    ? `${dIcon}<b>Day One</b> + ${oIcon}<b>Obsidian</b>，全新的日记体验`
    : '照片、心情、天气，一眼看完一个月';
  const line = el(host, 't', sub, px({ left: 136, top: 714, fontSize: 42, fontWeight: 500, color: '#606671', letterSpacing: '1px' }));
  line.querySelectorAll('img').forEach((img) => waits.push(img.decode().catch(() => {})));
  const world = el(host, 'world', '', px({ left: 0, top: 0 }));
  const cal = DaylineCal.build(world, { mediaBase: MEDIA, srcFor: (d) => (d === 18 ? HD : null) });
  world.style.transform = 'translate(1060px, 150px) rotate(-5deg) scale(1.05)';
  waits.push(cal.loaded);
}

// C · 照片墙 + 大字：满屏的日期格照片墙压暗，前面一块白色卡片写字。
if (v === 'c') {
  const wall = el(host, 'wall');
  wall.style.transform = 'rotate(-6deg) scale(2.8)';
  wall.style.transformOrigin = '0 0';
  wall.style.left = '-160px'; wall.style.top = '60px';
  let day = 1;
  for (let r = -1; r < 5; r++) {
    for (let c = 0; c < 9; c++) {
      const parts = Mobile.makeCell(wall, day, MEDIA, (d) => (d === 18 ? HD : null));
      Object.assign(parts.cell.style, px({ left: c * 100, top: r * 100 }));
      if (parts.img) waits.push(parts.img.decode().catch(() => {}));
      day = day % 21 + 1;
    }
  }
  el(host, 'shade');
  const panel = el(host, 'panel', '', px({ left: 140, top: 190, width: 1040, height: 640 }));
  el(panel, 'brand', `${Film.LOGO_SVG}<div>DAYLINE <span>· Obsidian 日记插件</span></div>`, px({ left: 70, top: 60 }));
  el(panel, 't', 'Obsidian 日记，', px({ left: 70, top: 178, fontSize: 116 }));
  el(panel, 't', '<em>别再住毛坯房</em>', px({ left: 70, top: 318, fontSize: 116 }));
  el(panel, 't', '装修一下，每一天都看得见', px({ left: 74, top: 500, fontSize: 46, fontWeight: 500, color: '#606671', letterSpacing: '1px' }));
}

window.render = () => {};
Promise.all(waits).then(() => { window.ready = true; });

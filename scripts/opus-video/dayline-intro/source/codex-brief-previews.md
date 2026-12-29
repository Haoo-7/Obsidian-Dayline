# Task: Build two style-preview pages (Plan A still, Plan C 4s clip) for a Dayline Journal promo video

## Context
- Repo: /Users/haoo/Desktop/Obsidian-Calendar-Sidebar/.claude/worktrees/vibrant-stonebraker-07e398 — an Obsidian plugin "Dayline Journal" that turns Markdown daily notes into a visual journal (photo-cover month calendar, mood colours, weather, timeline).
- We are making a 75s, 16:9, 1920x1080, 30fps Bilibili promo video, Chinese subtitles only, no voiceover. Video is produced as an HTML page exposing `window.render(t)`; a script screenshots it frame by frame.
- Project folder: `scripts/opus-video/dayline-intro/` (relative to the repo root above).
- Inputs already in place (read-only for you):
  - `scripts/opus-video/dayline-intro/source/media/dayline-0{1..6}-*.png` — 6 cover photos (900x600, except `04-garden` 600x900).
  - `scripts/opus-video/dayline-intro/source/ref-calendar-crop.png` and `source/dayline-showcase.png` — real screenshots of the plugin calendar. Match this look.
  - `scripts/opus-video/dayline-intro/source/dayline-logo.svg` — logo mark (uses `currentColor`; coral lens `#F1694D`).
  - `styles.css` lines 261–425 (`.cal-grid`, `.cal-day`, `.cal-day-overlay`, `.cal-day-num`, `.cal-entry-count`) — the real calendar cell styling. Read it, don't edit it.

## Calendar data (July 2026, week starts Monday, July 1 = Wednesday, 31 days)
Days 1–21 have a cover and a mood; days 22–31 are empty cells (light grey `#EDEFEC`, muted number). Mood colours: 2 → `#ee6a54`, 1 → `#f0b34f`, 0 → `#55b6c9`, -1 → `#4d6fb8`, -2 → `#7652c7`.

| day | cover | mood |  | day | cover | mood |
|---|---|---|---|---|---|---|
| 1 | 02-field | 1 | | 12 | 04-garden | 2 |
| 2 | 02-field | 2 | | 13 | 01-tide | 1 |
| 3 | 03-table | 0 | | 14 | 02-field | 2 |
| 4 | 04-garden | 2 | | 15 | 03-table | 0 |
| 5 | 05-night | 1 (badge `+1`) | | 16 | 04-garden | 1 |
| 6 | 06-water | 1 | | 17 | 05-night | -1 |
| 7 | 01-tide | 2 | | 18 | 06-water | 2 |
| 8 | 03-table | 1 | | 19 | 01-tide | 1 |
| 9 | 05-night | 0 | | 20 | 02-field | 2 |
| 10 | 04-garden | 2 | | 21 | 03-table | 2 |
| 11 | 03-table | -1 | | | | |

Cell look (from the screenshots): rounded square (radius ≈ 6/56 of cell width), cover photo `background-size: cover`, `rgba(0,0,0,0.35)` overlay, bold white date number top-left with text-shadow, small white cloud weather icon top-right (draw a simple inline SVG cloud), mood as a small filled dot bottom-left with a thin white ring, `+1` badge bottom-right in white bold small text. Weekday header row `一 二 三 四 五 六 日` in muted grey. Month title `2026年7月`.

## Shared visual rules
- Background `#F4F6F3`, ink `#17191E`, secondary text `#606671`, divider `#DDE3DE`, brand coral `#F1694D`.
- Font stack: `"PingFang SC", -apple-system, "Microsoft YaHei", "Noto Sans SC", sans-serif`. Headline weight 700–760.
- Use the 4 rules from the skill: picture is a pure function of t; no requestAnimationFrame / setTimeout / CSS transition / CSS animation; no `Math.random()` (seeded rnd only); no `will-change` on scaled or text elements.
- Page skeleton (required):
  ```html
  <script>
  window.ready = false;
  window.render = function (t) { /* compute everything from t, write styles */ };
  // wait for fonts AND all <img>/background images to decode, then:
  // window.render(0); window.ready = true;
  </script>
  ```
- Page renders at exactly 1920x1080 CSS px (body margin 0, overflow hidden, fixed 1920x1080 stage). Images referenced by relative path `../source/media/...`.
- Avoid the generic look: no dark background, no centred headline on a gradient, no fade-in-everything. Captions left-aligned.

## Task 1 — `scripts/opus-video/dayline-intro/previews/plan-a.html` (Plan A "一天一格", one still frame)
This is shot 3 of Plan A at its settled state (render at t=2.0 should look final; t=0→1.2 can animate things in with a closed-form spring, w≈15, z≈0.72).
- Layout 16:9. Left column (x ≈ 120–700): small logo mark + `DAYLINE` wordmark at top-left; caption block vertically centred: line 1 large (≈72px, weight 760) `每一天，`, line 2 `都有一张封面。`; under it a 28px secondary line `日记里的图片自动成为日期格背景`.
- Right side: a white card (radius 28, soft shadow) holding the calendar sidebar: month header `2026年7月` with ‹ › buttons, weekday row, full July grid as described. The card is big — the grid should be ≈ 1000px wide. Camera is pushed in: apply a scale ≈1.25 and translate so cell 18 sits slightly right of the card's visual centre; part of the card may be cropped by the frame edge on the right/bottom, that's intended.
- Cell 18 is highlighted (2px `#7B61FF`-ish accent ring like the screenshot's active date, slightly lifted with a shadow, scale 1.06). Other cells dimmed to ~55% brightness to focus attention.
- Four callout labels pointing at cell 18's parts with thin 1.5px ink lines ending in a small dot: `封面` → photo centre, `天气` → cloud icon, `心情` → mood dot, and for the `+1` badge use cell 5 instead: `同日多篇` → cell 5's badge (cell 5 not dimmed). Labels are white pills (radius 999, 22px text, ink colour, subtle shadow). Keep labels from overlapping each other or the caption.

## Task 2 — `scripts/opus-video/dayline-intro/previews/plan-c.html` (Plan C "从一格开始", 4-second clip)
One continuous camera pull-back, no cuts. World = the same calendar card as Task 1 at natural size, placed on the `#F4F6F3` page; camera = one transform (scale + translate) on a world container, computed from t.
- t=0: camera fully zoomed into cell 18 so the cover photo `06-water` fills the whole 1920x1080 frame (cell edge just outside frame). Slight slow push (Ken Burns) feeling, but the dominant motion is the pull-back.
- t=0.4 → t=3.2: pull back. Interpolate scale in log space (`exp(lerp(log s0, log s1, e))`) with a cubic in-out ease so the zoom feels even. Translate so cell 18 stays the focal point until it is ~1/3 in, then the whole month card drifts to the right 60% of the frame.
- During the pull-back, cell 18's own details (date number `18`, cloud, mood dot) become readable as soon as the cell is ≈ 1/2 frame wide — they must be crisp (real DOM text, not a raster).
- t=2.4 → 3.4: the caption enters on the left, left-aligned, line by line with a heavy spring (w≈10, z≈0.9) rising 24px: `每一天，` / `都被看见。` (≈84px, weight 760), then smaller `Dayline · Obsidian 可视化日记插件` (26px, secondary colour).
- t=3.4 → 4.0: hold (tiny continued drift is fine). Final frame: full July calendar card on the right ≈ 900px wide, caption on the left, nothing cropped.

## Constraints
- Only create/modify files inside `scripts/opus-video/dayline-intro/previews/`. Do not touch `src/`, `styles.css`, tests, or anything else in the repo.
- No network access, no new npm/pip packages, no CDN scripts or web fonts. Pure HTML/CSS/inline SVG/JS in each file.
- Do not commit.

## Acceptance
Run from the repo root (a Python venv with Playwright is already set up):
- `/Users/haoo/.venvs/opus-video/bin/python /Users/haoo/.claude/skills/xilo-opus-video/scripts/render.py scripts/opus-video/dayline-intro/previews/plan-a.html scripts/opus-video/dayline-intro/previews/plan-a.png --still 2.0 --size 1920x1080` produces a PNG.
- `/Users/haoo/.venvs/opus-video/bin/python /Users/haoo/.claude/skills/xilo-opus-video/scripts/render.py scripts/opus-video/dayline-intro/previews/plan-c.html scripts/opus-video/dayline-intro/previews/plan-c.mp4 --size 1920x1080 --fps 30 --duration 4` produces an MP4, and `--still 0.2`, `--still 1.8`, `--still 3.9` to `plan-c-0.png`, `plan-c-1.png`, `plan-c-2.png` produce stills.
- Open the PNGs and check: no text overflow, labels don't overlap, cell 18 is visibly the focus, images loaded (no blank cells), text crisp.
- If headless Chromium cannot launch inside your sandbox, say so in the report and stop after writing the HTML; the main session will render.

## Report
Return: files created, the render commands you ran and their output (including per-frame timing printed by render.py), anything you could not verify, and a one-paragraph description of each page's layout.

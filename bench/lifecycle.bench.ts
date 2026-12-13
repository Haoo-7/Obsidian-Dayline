import { createHash } from 'node:crypto';
import { strict as assert } from 'node:assert';
import { JSDOM } from 'jsdom';
import { bench, vi } from 'vitest';
import { installObsidianDomShim } from '../tests/setup/obsidian-dom';
import { JournalIndex } from '../src/journal-index';
import { JournalTimelineView } from '../src/journal-timeline-view';
import { calculateJournalStreakSummary, buildRecentMoodTrend } from '../src/journal-stats';
import { buildVault, makeBenchApp } from './vault';

vi.mock('obsidian', () => ({
  ItemView: class {
    contentEl = document.body.appendChild(document.createElement('div'));
    containerEl = this.contentEl;
  },
  Notice: class {},
  TFile: class {},
  setIcon() {},
}));

const notes = Number(process.env.BENCH_NOTES || 2000);
const files = buildVault({ notes });
const app = makeBenchApp(files);
const settings = { dailyFolder: 'Calendar/Daily', dailyNoteFormat: 'YYYY-MM-DD', displayLanguage: 'en' };
const today = new Date('2026-12-31T12:00:00Z');
// Read directly from the fixed-seed vault fixture, independently of the index.
// The generator emits newest first, but the trend must run oldest first.
const expectedTrend = [-1, -1, -2, 0, 0, 1, -1].map((score, i) => ({
  date: `2026-12-${25 + i}`,
  score: 6 - i < notes ? score : undefined,
}));
const query = 'morning walk';
const prefixes = ['m', 'mor', 'morning', 'morning 20', 'morning 2026', 'morning 2026-12'];
const dom = new JSDOM('<body></body>', { pretendToBeVisual: true });
installObsidianDomShim(dom.window);
let signature: string | undefined;

// Keep the exceptional cases and their metadata separate from timed samples.
async function checkMixedEntries() {
  const [early, late] = buildVault({ notes: 2 });
  const date = '2026-12-31';
  const remote = 'https://example.org/a%2Fb.jpg?sig=A%2BB';
  early.frontmatter = { date, title: 'Daily Note' };
  early.content = '# Daily Note\n## 2026 / q4\n## Tasks\nHarbor lights\n![[Photos/Blue%20Bay.jpg|80]]';
  early.embeds = [{ link: 'Photos/Blue%20Bay.jpg' }, { link: remote }];
  late.frontmatter = { date, title: 'Evening' };
  late.content = '## Freewrite\nRiver ferry\n## Tasks\nHidden task';
  late.embeds = [];
  const index = new JournalIndex(makeBenchApp([early, late]), path => {
    const newer = path === late.path;
    const updatedAt = newer ? '2026-12-31T20:00:00Z' : '2026-12-31T08:00:00Z';
    return { score: newer ? 2 : -1, labels: [], updatedAt, recordedAt: updatedAt };
  });
  await index.refresh(settings);
  const entries = index.getEntries();
  assert.deepEqual(entries.map(e => [e.date, e.title, e.excerpt]), [
    [date, 'Evening', 'River ferry'],
    [date, 'Daily Note', 'Harbor lights'],
  ]);
  assert.deepEqual(entries[1].media?.map(item => item.normalizedLink), ['Photos/Blue Bay.jpg', remote]);
  assert.deepEqual(index.filter({ query: 'harbor', media: 'image' }).map(e => e.path), [early.path]);
  assert.deepEqual(buildRecentMoodTrend(entries, today, 2, 'UTC'), [
    { date: '2026-12-30', score: undefined },
    { date, score: 2 },
  ]);
}
await checkMixedEntries();

// Keep timestamps paired per sample. No window exists at refresh time, so no
// idle callback can prepare search text before the first query.
bench('fresh search and separate fresh timeline (see paired ms)', async () => {
  const start = performance.now();
  const index = new JournalIndex(app);
  await index.refresh(settings);
  const built = performance.now();
  const first = index.filter({ query });
  const searched = performance.now();
  const hot = index.filter({ query });
  const repeated = performance.now();
  const typed = prefixes.map((query) => index.filter({ query }));
  const done = performance.now();
  const entries = index.getEntries();
  assert.equal(entries.length, notes);
  assert.deepEqual(first.map(e => e.path), hot.map(e => e.path));
  const hash = createHash('sha256');
  for (const list of [first, ...typed]) hash.update(JSON.stringify(list.map(e => e.path)));
  for (const entry of entries) hash.update(JSON.stringify(entry.normalizedSearchText));
  const digest = hash.digest('hex');
  signature ??= digest;
  assert.equal(digest, signature);

  const fresh = new JournalIndex(app);
  await fresh.refresh(settings);
  vi.stubGlobal('window', dom.window);
  vi.stubGlobal('document', dom.window.document);
  vi.stubGlobal('HTMLElement', dom.window.HTMLElement);
  const view = new JournalTimelineView({}, {
    settings, journalIndex: fresh, capabilities: { isMobile: false },
    thumbnailService: { isImageLink: () => true, loadFirst: async () => null },
  });
  try {
    const opened = performance.now();
    view.render();
    const rendered = performance.now();
    assert.equal(view.contentEl.querySelectorAll('.journal-timeline-entry').length, Math.min(notes, 50));
    const statsStart = performance.now();
    const summary = calculateJournalStreakSummary(entries, today, { weatherTimezone: 'UTC' });
    const trend = buildRecentMoodTrend(entries, today, 7, 'UTC');
    const statsEnd = performance.now();
    assert.equal(summary.currentStreak, notes);
    assert.deepEqual(trend, expectedTrend);
    const ms = [built - start, searched - built, searched - start, repeated - searched,
      done - repeated, rendered - opened, statsEnd - statsStart];
    console.log('paired ms', ms.map(v => v.toFixed(3)).join(' '), digest, typed.map(list => list.length).join('/'));
  } finally {
    await view.onClose();
    view.contentEl.remove();
    vi.unstubAllGlobals();
  }
}, { throws: true, time: 0, iterations: 7, warmupTime: 0, warmupIterations: 1 });

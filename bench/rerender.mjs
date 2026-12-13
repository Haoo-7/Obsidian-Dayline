// Build identical browser and JSDOM fixtures from the real renderers. All
// imports except these three files come from the same working tree.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';

export async function rendererBundle(source = 'current') {
  const read = name => {
    if (source === 'base') return execFileSync('git', ['show', `30ee496:src/${name}`], { encoding: 'utf8' });
    return readFileSync(resolve(source === 'current' ? 'src' : source, name), 'utf8');
  };
  const plugin = read('plugin.ts');
  const start = plugin.indexOf('class CalendarView extends ItemView');
  const end = plugin.indexOf('class MobileDaylineView extends ItemView', start);
  if (start < 0 || end < 0) throw Error('Cannot locate CalendarView');
  const result = await build({
    stdin: {
      resolveDir: resolve('src'), loader: 'ts',
      contents: `
        import { ItemView, setIcon } from 'obsidian';
        import { JournalTimelineView } from './journal-timeline-view';
        import { formatCalendarMonth, formatJournalDate, getCalendarGridOffset, getCalendarWeekdays, moodLabel, t } from './i18n';
        import { formatDateParts } from './date-utils';
        import { resolveDailyNotePath } from './daily-note';
        import { getMoodColor } from './mood';
        import { calendarMoodMarkerClass, isCurrentCalendarMonth, shouldShowCalendarMood, shouldShowCalendarWrittenMarker } from './calendar-display';
        import { calendarCellTouchRouting, bindOpenOnPointer } from './touch-targets';
        import { shouldOpenCalendarDateFromPointer } from './media-interaction';
        import { usesPhoneLayout } from './platform-capabilities';
        import { installObsidianDomShim } from '../tests/setup/obsidian-dom';
        const _daylineDate = () => '2026-12-15';
        ${plugin.slice(start, end)}
        export { CalendarView, JournalTimelineView, installObsidianDomShim };
      `,
    },
    bundle: true, write: false, format: 'iife', globalName: 'renderer',
    plugins: [{
      name: 'render-source',
      setup(builder) {
        builder.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'host', namespace: 'bench' }));
        builder.onLoad({ filter: /.*/, namespace: 'bench' }, () => ({
          contents: `export class ItemView {
            contentEl = document.body.appendChild(document.createElement('div'));
            containerEl = this.contentEl;
          }
          export class TFile {}
          export class Notice {}
          export function setIcon() {}`,
        }));
        builder.onLoad({ filter: /\/(journal-timeline-view|touch-targets)\.ts$/ }, ({ path }) => ({
          contents: read(path.split('/').pop()), loader: 'ts',
        }));
      },
    }],
  });
  return result.outputFiles[0].text;
}

// This function is also executed verbatim in a local Chromium page.
export function measure(renderers, layout = false) {
  const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const rows = [];
  for (const [name, renderer] of Object.entries(renderers)) {
    renderer.installObsidianDomShim(window);
    for (const kind of ['timeline', 'calendar']) {
      for (const changed of [false, true]) {
        const entries = Array.from({ length: 50 }, (_, i) => ({
          path: `Daily/${i}.md`, title: `Journal ${i}`, excerpt: 'Morning walk',
          date: new Date(Date.UTC(2026, 11, 31 - i)).toISOString().slice(0, 10),
          mood: { score: i % 5 - 2 }, attachments: [], media: [], tags: [],
          createdAt: '2026-12-01T12:00:00Z',
        }));
        const plugin = {
          settings: { displayLanguage: 'en', dailyFolder: 'Daily', weatherEnabled: false },
          capabilities: {}, journalIndex: { isReady: true, getEntries: () => entries },
        };
        const calendar = kind === 'calendar';
        const days = new Map(entries.slice(0, 31).map(e => [e.date, {
          date: e.date, entries: [e], entryCount: 1, primaryEntryPath: e.path,
          mood: e.mood, hasRecord: true, media: [],
        }]));
        const noop = () => {};
        const view = calendar ? Object.assign(Object.create(renderer.CalendarView.prototype), {
          contentEl: document.body.appendChild(document.createElement('div')),
          displayMonth: new Date(2026, 11, 1), monthCache: new Map([['2026-11', days]]),
          weather: { hasCachedSnapshot: () => false }, plugin,
          _ensureExifTooltip: noop, _renderWeatherCard: noop, _renderOnThisDayHeader: noop,
          _renderOnThisDayEntry: noop, _renderMobileModeControls: noop,
        }) : new renderer.JournalTimelineView({}, plugin);
        const root = view.contentEl;
        root.className = calendar ? 'cal-sidebar cal-calendar-content' : 'journal-timeline-view';
        root.style.width = '380px';
        const list = calendar ? null : root.createDiv({ cls: 'journal-timeline-list' });
        const paint = () => {
          if (calendar) view.render();
          else view.renderList(list, entries);
          if (layout) root.getBoundingClientRect();
        };
        const selector = calendar ? '.cal-day-num' : '.journal-timeline-entry';
        const verify = () => {
          if (root.querySelectorAll(selector).length !== (calendar ? 31 : 50)) throw Error('Incomplete render');
          const item = entries[15];
          const card = root.querySelector(calendar ? `[data-calendar-focus="day-${item.date}"]` : `[data-path="${item.path}"]`);
          if (!card.querySelector(calendar ? `.mood-${item.mood.score}` : 'h3')
            || (!calendar && card.querySelector('h3').textContent !== item.title)) throw Error('Stale result');
        };
        const prepare = i => {
          if (!changed) return;
          const item = entries[15] = { ...entries[15], title: `Revised ${i}`, mood: { score: i % 2 } };
          days.set(item.date, { ...days.get(item.date), entries: [item], mood: item.mood });
        };
        // Count registrations and HTML element creations outside timed samples.
        const count = () => {
          const create = document.createElement;
          const proto = window.EventTarget.prototype;
          const listen = proto.addEventListener;
          let nodes = 0, listeners = 0, weatherProbes = 0, dailyPaths = 0;
          const weather = view.weather;
          const app = view.app;
          if (calendar) {
            view.weather = { hasCachedSnapshot: () => { weatherProbes++; return false; } };
            // Each real resolveDailyNotePath call reads the Daily Notes config once.
            view.app = { internalPlugins: { getPluginById() { dailyPaths++; } } };
          }
          document.createElement = function (...args) { nodes++; return create.apply(this, args); };
          proto.addEventListener = function (...args) {
            if (this instanceof window.Element && this.closest('.cal-grid, .journal-timeline-list, .journal-timeline-pending-edit')) listeners++;
            return listen.apply(this, args);
          };
          try { paint(); } finally {
            document.createElement = create;
            proto.addEventListener = listen;
            if (calendar) { view.weather = weather; view.app = app; }
          }
          verify();
          return calendar ? { nodes, listeners, weatherProbes, dailyPaths } : { nodes, listeners };
        };
        const first = count();
        prepare(1);
        const repeat = count();
        const samples = [];
        for (let i = 2; i < 2 + 5 + 21; i++) {
          prepare(i);
          const start = performance.now();
          paint();
          const ms = performance.now() - start;
          verify();
          if (i >= 7) samples.push(ms);
        }
        rows.push({ name, kind, changed, first, repeat, n: samples.length, medianMs: +median(samples).toFixed(3) });
        root.remove();
      }
    }
  }
  return rows;
}

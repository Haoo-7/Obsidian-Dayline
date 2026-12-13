// @ts-nocheck
// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import moment from 'moment';
import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendBadgeSvg } from '../src/badge-svg';
import { calendarMediaAccessibilityLabel, calendarEntryAffectsDisplay, calendarMoodMarkerClass, isCurrentCalendarMonth, shouldShowCalendarMood, shouldShowCalendarWrittenMarker } from '../src/calendar-display';
import { formatDateParts, joinVaultPath } from '../src/date-utils';
import {
  formatCalendarMonth,
  formatJournalDate,
  getCalendarGridOffset,
  getCalendarWeekdays,
  getDisplayLanguage,
  LOCALE_TAGS,
  moodLabel,
  t,
} from '../src/i18n';
import { localize as _l } from '../src/locale';
import { getMoodColor } from '../src/mood';
import {
  clearOnThisDayStrip,
  createStandaloneOnThisDayHost,
  mountOnThisDayStrip,
  onThisDayStripMeta,
  onThisDayYearsAgo,
  parseOnThisDayMonthDay,
  pickOnThisDayPreview,
  resolveWeatherOnThisDayHost,
} from '../src/on-this-day-entry';
import { getMediaControlOwner, shouldAddMediaInfoControl, shouldOpenCalendarDateFromPointer } from '../src/media-interaction';
import { bindNoteMediaLongPress, shouldUseNoteMediaLongPress } from '../src/note-media-press';
import { calendarCellTouchRouting, bindOpenOnPointer } from '../src/touch-targets';
import { usesPhoneLayout } from '../src/platform-capabilities';
import { cssUrl } from '../src/css-url';
import * as dailyNote from '../src/daily-note';
import { buildCalendarCellMenuSpec } from '../src/context-menu-actions';
import { populateJournalMenu } from '../src/journal-menu';

vi.mock('obsidian', () => ({ Notice: class {} }));

// Execute the real CalendarView class with only its host services stubbed, the
// same way `calendar-navigation-behavior.test.ts` does.
const source = readFileSync(join(process.cwd(), 'src/plugin.ts'), 'utf8');
const ast = ts.createSourceFile('plugin.ts', source, ts.ScriptTarget.Latest, true);
function loadClass(name, dependencies) {
  const node = ast.statements.find((item) => ts.isClassDeclaration(item) && item.name?.text === name);
  const source = ts.transpile(node.getText(ast), { target: ts.ScriptTarget.ES2022 });
  return new Function(...Object.keys(dependencies), `${source}; return ${name};`)(...Object.values(dependencies));
}

let document;
let phoneLayout = false;
let daylineDate = () => '2026-08-15';
const noticeMessages: string[] = [];
const creationRequests: unknown[] = [];
const localizeSpy = vi.fn((language, key) => `${language}:${key}`);
const displayLanguageSpy = vi.fn((settings) => (
  settings?.displayLanguage === 'system'
    ? 'ja'
    : settings?.displayLanguage || settings?.weatherLanguage || 'en'
));

class TestTFile {}
const shownMenus = [];
class TestMenu {
  items = [];
  position = null;
  setUseNativeMenu() {}
  addSeparator() {}
  showAtMouseEvent() { shownMenus.push(this); }
  addItem(build) {
    const item = { title: null, handler: null };
    build({
      setTitle(title) { item.title = title; return this; },
      setIcon() { return this; },
      onClick(handler) { item.handler = handler; return this; },
    });
    this.items.push(item);
    return this;
  }
  showAtPosition(position) { this.position = position; shownMenus.push(this); }
}
class TestNotice {
  constructor(message) {
    noticeMessages.push(String(message));
  }
}

const CalendarView = loadClass('CalendarView', {
  ...dailyNote,
  buildCalendarCellMenuSpec,
  populateJournalMenu,
  ItemView: class {},
  TFile: TestTFile,
  Notice: TestNotice,
  Menu: TestMenu,
  t,
  formatCalendarMonth,
  formatJournalDate,
  getCalendarWeekdays,
  getCalendarGridOffset,
  getDisplayLanguage: displayLanguageSpy,
  LOCALE_TAGS,
  moodLabel,
  _l: localizeSpy,
  setIcon: () => {},
  calendarCellTouchRouting,
  bindOpenOnPointer,
  usesPhoneLayout: () => phoneLayout,
  shouldOpenCalendarDateFromPointer,
  getMediaControlOwner,
  shouldAddMediaInfoControl,
  shouldUseNoteMediaLongPress,
  bindNoteMediaLongPress,
  _daylineDate: () => daylineDate(),
  formatDateParts,
  joinVaultPath,
  shouldShowCalendarMood,
  shouldShowCalendarWrittenMarker,
  calendarEntryAffectsDisplay,
  calendarMoodMarkerClass,
  calendarMediaAccessibilityLabel,
  isCurrentCalendarMonth,
  getMoodColor,
  _iconUrl: () => 'icon.svg',
  validateWeatherCoordinates: () => true,
  shouldShowCalendarWeatherCard: () => true,
  shouldShowCalendarWeatherBadge: (settings) => settings?.showCalendarWeatherBadge === true,
  shouldShowCalendarWeatherLocation: () => false,
  weatherConditionLabel: () => 'cond',
  buildWeatherCardParts: () => ({ detail: [], extra: [] }),
  buildWeatherStatus: () => [],
  normalizeWeatherDisplayFields: () => [],
  weatherBadgeIcon: (snap) => snap.badge || 'badge-sun.svg',
  BADGE_ICON_CATEGORY: { 'badge-rain.svg': 'rain' },
  BADGE_SVG: {
    'badge-sun.svg': '<svg xmlns="http://www.w3.org/2000/svg"><circle/></svg>',
    'badge-rain.svg': '<svg xmlns="http://www.w3.org/2000/svg"><path/></svg>',
  },
  appendBadgeSvg,
  HEIC_EXTS: ['heic', 'heif'],
  hasExistingImage: () => false,
  resolveCapabilityRoute: () => 'full',
  clearOnThisDayStrip,
  resolveWeatherOnThisDayHost,
  createStandaloneOnThisDayHost,
  mountOnThisDayStrip,
  pickOnThisDayPreview,
  onThisDayStripMeta,
  onThisDayYearsAgo,
  parseOnThisDayMonthDay,
  shouldShowHeaderOnThisDayEntry: () => false,
  shouldShowMergedOnThisDayEntry: () => false,
  MEDIA_EXTENSIONS: [],
  MEDIA_IMAGE_EXTENSIONS: [],
  classifyMediaLink: () => ({ extension: '' }),
  normalizeMediaLink: (value) => String(value ?? ''),
  createMediaAttachment: () => null,
  cssUrl,
  CreateNoteModal: class { constructor(...args) { creationRequests.push(args); } open() {} },
  shouldPreserveCalendarSelection: () => false,
  createEl: (tag) => document.createElement(tag),
  createDiv: () => document.createElement('div'),
  createSpan: () => document.createElement('span'),
});

beforeEach(() => {
  document = new JSDOM('<!doctype html><body></body>').window.document;
  const prototype = document.defaultView.HTMLElement.prototype;
  prototype.empty = function () { this.replaceChildren(); };
  prototype.addClass = function (...names) { this.classList.add(...names); };
  prototype.removeClass = function (...names) { this.classList.remove(...names); };
  prototype.setText = function (text) { this.textContent = text; };
  prototype.createEl = function (tag, options = {}) {
    const element = document.createElement(tag);
    if (options.cls) element.className = options.cls;
    if (options.text !== undefined) element.textContent = options.text;
    if (options.value !== undefined) element.value = options.value;
    for (const [key, value] of Object.entries(options.attr || {})) element.setAttribute(key, value);
    this.append(element);
    return element;
  };
  prototype.createDiv = function (options) { return this.createEl('div', options); };
  prototype.createSpan = function (options) { return this.createEl('span', options); };
  noticeMessages.length = 0;
  creationRequests.length = 0;
  shownMenus.length = 0;
  phoneLayout = false;
  localizeSpy.mockClear();
  displayLanguageSpy.mockClear();
});

afterEach(() => {
  delete window.moment;
  vi.useRealTimers();
  vi.restoreAllMocks();
  daylineDate = () => '2026-08-15';
});

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function flush() { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }

function baseSettings(overrides = {}) {
  return {
    displayLanguage: 'en',
    weatherLanguage: 'en',
    dailyFolder: 'Daily',
    weatherEnabled: true,
    weatherLatitude: '1',
    weatherLongitude: '2',
    weatherUnits: 'metric',
    weatherTtlHours: 2,
    showCalendarWeatherCard: false,
    showCalendarWeatherBadge: false,
    showCalendarMood: false,
    ...overrides,
  };
}

function makeWeather() {
  return {
    getSnapshot: vi.fn(async () => null),
    forceRefresh: vi.fn(async () => null),
    isSnapshotCompatible: () => true,
    hasCachedSnapshot: () => false,
    getCachedSnapshot: () => null,
    _shouldFetch: vi.fn(() => false),
  };
}

function makeView({ weather = makeWeather(), settings = baseSettings(), moodStore } = {}) {
  const view = Object.create(CalendarView.prototype);
  Object.assign(view, {
    contentEl: document.body.createDiv({ attr: { tabindex: '0' } }),
    containerEl: document.body.createDiv(),
    displayMonth: new Date(2026, 7, 1),
    monthCache: new Map(),
    activeDate: '2026-08-01',
    plugin: {
      settings,
      journalIndex: { isReady: true },
      capabilities: {},
      moodStore: moodStore || { get: () => undefined },
      _endExifHover: () => {},
      _syncDaylineRibbon: () => {},
    },
    weather,
    _renderMobileModeControls: () => {},
    _ensureExifTooltip: () => {},
    _renderWeatherCard: vi.fn(),
    _renderOnThisDayHeader: () => {},
    _renderOnThisDayEntry: () => {},
    buildMonthCache: vi.fn(async () => {}),
  });
  return view;
}

function cellOf(view, dateStr) {
  return view.contentEl.querySelector(`[data-calendar-focus="day-${dateStr}"]`);
}

/* ------------------------------------------------------------------------ *
 * P-14: display and edit must agree on which path owns the mood
 * ------------------------------------------------------------------------ */

describe('calendar mood path consistency (P-14)', () => {
  it('reads the mood from the same primary entry path the picker edits', () => {
    const lookedUp = [];
    const settings = baseSettings({ showCalendarMood: true });
    const view = makeView({
      settings,
      moodStore: {
        get: (path) => {
          lookedUp.push(path);
          return path === 'Journal/Other/2026-08-05.md' ? { score: 2 } : undefined;
        },
      },
    });
    view.monthCache.set(view._monthKey(view.displayMonth), new Map([
      ['2026-08-05', {
        date: '2026-08-05',
        entries: [],
        entryCount: 1,
        hasRecord: true,
        primaryEntryPath: 'Journal/Other/2026-08-05.md',
        path: 'Journal/Other/2026-08-05.md',
        media: [],
        images: [],
      }],
    ]));

    view.render();

    expect(lookedUp).toContain('Journal/Other/2026-08-05.md');
    expect(lookedUp).not.toContain('Daily/2026-08-05.md');
    const button = view.contentEl.querySelector('.cal-mood-button');
    expect(button.classList.contains('mood-2')).toBe(true);
  });
});

/* ------------------------------------------------------------------------ *
 * P-15: a superseded refresh must not leave loading state or paint elsewhere
 * ------------------------------------------------------------------------ */

describe('a date with several notes', () => {
  const evening = { path: 'Daily/2026-08-05-evening.md', title: 'Evening Check-in', mood: { score: -1 } };
  const night = { path: 'Daily/2026-08-05.md', title: 'Night Pass', mood: { score: 1 } };
  const press = (cell) => cell.dispatchEvent(new document.defaultView.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  const cellFor = (view, date) => view.contentEl.querySelector(`[data-calendar-focus="day-${date}"]`);

  it('asks which note to open, the note the cell shows first', () => {
    const view = makeView();
    view._openNote = vi.fn();
    view.monthCache.set(view._monthKey(view.displayMonth), new Map([
      ['2026-08-05', {
        date: '2026-08-05', entries: [evening, night], entryCount: 2, hasRecord: true,
        primaryEntryPath: night.path, path: night.path, media: [], images: [],
      }],
    ]));
    view.render();

    press(cellFor(view, '2026-08-05'));

    expect(view._openNote).not.toHaveBeenCalled();
    expect(shownMenus).toHaveLength(1);
    // Plain-text labels: macOS shows Obsidian menus natively, text only. Each row
    // names its mood, so the two can be told apart without opening either.
    const titles = shownMenus[0].items.map((item) => item.title);
    expect(titles).toEqual(['Night Pass · Good', 'Evening Check-in · Low']);
    shownMenus[0].items[1].handler();
    expect(view._openNote).toHaveBeenCalledWith('2026-08-05', evening.path);
  });

  it('opens a date with one note directly', () => {
    const view = makeView();
    view._openNote = vi.fn();
    view.monthCache.set(view._monthKey(view.displayMonth), new Map([
      ['2026-08-05', {
        date: '2026-08-05', entries: [night], entryCount: 1, hasRecord: true,
        primaryEntryPath: night.path, path: night.path, media: [], images: [],
      }],
    ]));
    view.render();

    press(cellFor(view, '2026-08-05'));

    expect(shownMenus).toHaveLength(0);
    expect(view._openNote).toHaveBeenCalledWith('2026-08-05', night.path);
  });
});

describe('calendar header and weather marks', () => {
  it('puts the month title before both arrows', () => {
    const view = makeView();
    view.render();
    const keys = [...view.contentEl.querySelector('.cal-header').children]
      .map((element) => element.getAttribute('data-calendar-focus'))
      .filter(Boolean);
    expect(keys.slice(0, 3)).toEqual(['title', 'previous', 'next']);
  });

  it('draws a weather icon only on dates that have a journal entry', () => {
    const weather = makeWeather();
    weather.hasCachedSnapshot = () => true;
    weather.getCachedSnapshot = () => ({ temperature: 30, units: 'metric', icon: 'clear-day.svg' });
    const view = makeView({ weather, settings: baseSettings({ showCalendarWeatherBadge: true }) });
    view.monthCache.set(view._monthKey(view.displayMonth), new Map([
      ['2026-08-05', { date: '2026-08-05', entries: [{ path: 'Daily/2026-08-05.md' }], entryCount: 1, hasRecord: true, hasWeather: true, path: 'Daily/2026-08-05.md', media: [], images: [] }],
      ['2026-08-06', { date: '2026-08-06', entries: [], entryCount: 0, hasRecord: false, hasWeather: true, path: 'Daily/2026-08-06.md', media: [], images: [] }],
    ]));
    view.render();

    const badge = (date) => view.contentEl.querySelector(`[data-calendar-focus="day-${date}"] .cal-weather-badge`);
    expect(badge('2026-08-05')).not.toBeNull();
    expect(badge('2026-08-06')).toBeNull();
  });

  it('shows the place alone and keeps the label as its accessible name', () => {
    const view = makeView();
    const line = document.createElement('div');
    view._setWeatherLocation(line, 'en', 'Guangzhou, China');
    expect(line.textContent).toBe('Guangzhou, China');
    expect(line.getAttribute('aria-label')).toBe('en:weatherLocation: Guangzhou, China');
  });
});

describe('weather refresh staleness (P-15)', () => {
  it('clears the loading state without touching a newer date when superseded', async () => {
    const view = makeView();
    const snapshot = { date: '2026-08-01', temperature: 20, units: 'metric', icon: 'overcast.svg' };
    const pending = deferred();
    view.weather.forceRefresh = vi.fn(() => pending.promise);

    const refreshing = view._performRefresh('2026-08-01', null);
    expect(view._weatherLoading).toBe(true);

    // The user navigated or the grid redrew while the request was in flight.
    view._fetchToken++;
    view._weatherCardDate = '2026-08-02';
    view._weatherSnapshot = null;
    view._weatherError = false;
    pending.resolve(snapshot);
    await refreshing;

    expect(view._weatherLoading).toBe(false);
    expect(view._weatherSnapshot).toBeNull();
    expect(view._weatherError).toBe(false);
  });

  it('does not paint a failed refresh onto a different date', async () => {
    const view = makeView();
    const pending = deferred();
    view.weather.forceRefresh = vi.fn(() => pending.promise);

    const refreshing = view._performRefresh('2026-08-01', null);
    view._fetchToken++;
    view._weatherCardDate = '2026-08-02';
    view._weatherError = false;
    pending.reject(new Error('boom'));
    await refreshing;

    expect(view._weatherError).toBe(false);
    expect(noticeMessages).toEqual([]);
    expect(view._weatherLoading).toBe(false);
  });

  it('still reports a failure for the date that is on screen', async () => {
    const view = makeView();
    view._weatherCardDate = '2026-08-01';
    view.weather.forceRefresh = vi.fn(async () => { throw new Error('boom'); });

    await view._performRefresh('2026-08-01', null);

    expect(view._weatherError).toBe(true);
    expect(noticeMessages).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------------ *
 * P-17.3: a date click and its active-leaf-change must rebuild the grid once
 * ------------------------------------------------------------------------ */

describe('calendar render coalescing (P-17)', () => {
  it('opens the existing official daily note before the index has a path', async () => {
    window.moment = moment;
    const file = Object.assign(new TestTFile(), { path: 'Official/2026/10/2026-10-21.md' });
    const view = makeView();
    view.plugin.settings.followDailyNotes = true;
    view.plugin.journalIndex = { isReady: false };
    view.app = {
      vault: { getAbstractFileByPath: (path) => path === file.path ? file : null },
      internalPlugins: { getPluginById: () => ({
        enabled: true, instance: { options: { folder: 'Official', format: 'YYYY/MM/YYYY-MM-DD' } },
      }) },
    };
    view.plugin.openJournalFile = vi.fn(async () => ({}));
    view._syncActiveDate = vi.fn();
    view._scheduleRender = vi.fn();
    view._triggerWeatherAfterOpen = vi.fn();

    view._openNote('2026-10-21');
    await flush();

    expect(view.plugin.openJournalFile).toHaveBeenCalledWith(file);
    expect(creationRequests).toHaveLength(0);
  });

  it('rebuilds the grid once for a click plus its active-leaf-change', async () => {
    const file = new TestTFile();
    Object.assign(file, { path: 'Daily/2026-08-05.md' });
    const view = makeView();
    view.app = {
      workspace: { activeLeaf: null },
      vault: { getAbstractFileByPath: (path) => (path === file.path ? file : null) },
    };
    view.plugin.openJournalFile = vi.fn(async () => ({}));
    view.render = vi.fn();
    view._syncActiveDate = vi.fn();
    view._triggerWeatherAfterOpen = vi.fn();

    const frames = [];
    const originalRaf = window.requestAnimationFrame;
    window.requestAnimationFrame = (callback) => { frames.push(callback); return frames.length; };
    try {
      view._openNote('2026-08-05');
      await flush();
      view._handleActiveLeafChange();

      // Nothing paints synchronously: both triggers coalesce into one frame.
      expect(view.render).not.toHaveBeenCalled();
      expect(frames).toHaveLength(1);

      for (const callback of frames.splice(0)) callback(0);
      expect(view.render).toHaveBeenCalledTimes(1);
    } finally {
      window.requestAnimationFrame = originalRaf;
    }
  });

  it('keeps the global EXIF cache across a full refresh', async () => {
    const view = makeView();
    view.exifCache = { invalidate: vi.fn() };
    view._otdProvider = { invalidate: vi.fn(), ensureDateIndex: async () => {}, dateIndexSnapshot: new Set() };
    view.render = vi.fn();

    await view.refresh();

    expect(view.buildMonthCache).toHaveBeenCalled();
    expect(view.render).toHaveBeenCalledTimes(1);
    expect(view.exifCache.invalidate).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------------ *
 * P-20: the today highlight follows the clock across midnight
 * ------------------------------------------------------------------------ */

describe('calendar day keyboard navigation', () => {
  it('moves focus by a day and a week, and turns the month at the edge', async () => {
    const view = makeView();
    view.render();
    cellOf(view, '2026-08-15').focus();

    await view._moveDayFocus('2026-08-15', 1);
    expect(document.activeElement).toBe(cellOf(view, '2026-08-16'));

    await view._moveDayFocus('2026-08-16', 7);
    expect(document.activeElement).toBe(cellOf(view, '2026-08-23'));

    await view._moveDayFocus('2026-08-31', 1);
    expect(view.displayMonth.getMonth()).toBe(8);
    expect(document.activeElement).toBe(cellOf(view, '2026-09-01'));

    await view._moveDayFocus('2026-09-01', -7);
    expect(view.displayMonth.getMonth()).toBe(7);
    expect(document.activeElement).toBe(cellOf(view, '2026-08-25'));
  });
});

describe('midnight today highlight (P-20)', () => {
  it('moves the highlight at midnight without waiting for another redraw', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 7, 15, 23, 59, 30));
    const pad = (value) => String(value).padStart(2, '0');
    daylineDate = () => {
      const now = new Date();
      return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    };
    const view = makeView();

    view.render();
    expect(cellOf(view, '2026-08-15').classList.contains('cal-today')).toBe(true);

    view._scheduleMidnightRefresh();
    vi.advanceTimersByTime(90 * 1000);

    expect(cellOf(view, '2026-08-16').classList.contains('cal-today')).toBe(true);
    expect(cellOf(view, '2026-08-15').classList.contains('cal-today')).toBe(false);
  });

  /* The panel keeps its 1-9999 range (raising `min` to 100 would remove a real
     capability), so the year construction must stay correct for 0-99. This
     guards the chosen option; the actual P-20 code change is the timer above. */
  it('keeps the header and the grid on the same year when jumping to year 42', async () => {
    const view = makeView();
    view.render();

    view.contentEl.querySelector('[data-calendar-focus="title"]').click();
    view.contentEl.querySelector('[data-calendar-focus="jump-year"]').value = '42';
    view.contentEl.querySelector('[data-calendar-focus="jump-month"]').value = '2';
    view.contentEl.querySelector('[data-calendar-focus="jump-apply"]').click();
    await flush();

    expect(view.displayMonth.getFullYear()).toBe(42);
    expect(view.displayMonth.getMonth()).toBe(2);
    expect(view.contentEl.querySelector('[data-calendar-focus="title"]').textContent).toContain('42');
  });
});

/* ------------------------------------------------------------------------ *
 * J-08: the calendar view owns the On This Day panel it opened
 * ------------------------------------------------------------------------ */

describe('calendar On This Day teardown (J-08)', () => {
  it('closes the provider panel when the view closes', () => {
    const closeModal = vi.fn();
    const view = makeView();
    view._otdProvider = { closeModal };
    view._overlayContainers = new Set();
    view._hostPositionMarkers = new Set();
    view._exifObservers = new Map();

    view.onClose();

    expect(closeModal).toHaveBeenCalledTimes(1);
  });
});

/* ------------------------------------------------------------------------ *
 * U-08: the locale used for weather labels follows the system language live
 * ------------------------------------------------------------------------ */

describe('live display language for weather labels (U-08)', () => {
  it('resolves the label locale at call time instead of the stored weatherLanguage', () => {
    const settings = baseSettings({
      displayLanguage: 'system',
      weatherLanguage: 'zh',
      showCalendarWeatherCard: true,
    });
    const view = makeView({ settings });
    delete view._renderWeatherCard;

    view.render();

    const languages = localizeSpy.mock.calls.map((call) => call[0]);
    expect(languages).toContain('ja');
    expect(languages).not.toContain('zh');
  });
});

/* ------------------------------------------------------------------------ *
 * A full index refresh must ask the plugin — not the view — to pre-warm the
 * HEIC thumbnail cache. The call used to be `this._scheduleHeicThumbPrewarm()`
 * on the view, which has no such method: the refresh logged "Calendar index
 * refresh failed" and the pre-warm never ran again after startup.
 * ------------------------------------------------------------------------ */

describe('thumbnail pre-warm after a full index refresh', () => {
  it('asks the plugin to pre-warm after a non-file index change', async () => {
    const view = makeView();
    view.refresh = vi.fn(async () => {});
    const prewarm = vi.fn();
    view.plugin._scheduleHeicThumbPrewarm = prewarm;

    await expect(view._onJournalIndexChanged({ type: 'applied' })).resolves.toBeUndefined();

    expect(view.refresh).toHaveBeenCalledTimes(1);
    expect(prewarm).toHaveBeenCalledTimes(1);
  });

  it('leaves pre-warming to the file-change path', async () => {
    const view = makeView();
    view.refresh = vi.fn(async () => {});
    const prewarm = vi.fn();
    view.plugin._scheduleHeicThumbPrewarm = prewarm;

    await view._onJournalIndexChanged({
      type: 'file',
      entry: { date: '2026-08-03', path: 'Daily/2026-08-03.md' },
    });

    expect(prewarm).not.toHaveBeenCalled();
  });
});


describe('calendar date identity and delegated interactions', () => {
  const date = '2026-08-05';
  const other = '2026-08-06';
  const summary = {
    date, hasRecord: true, entryCount: 2, primaryEntryPath: 'a.md',
    entries: [{ path: 'a.md', title: 'First' }, { path: 'b.md', title: 'Second' }],
  };
  function setup() {
    const view = makeView({ settings: baseSettings({ showCalendarMood: true }) });
    const days = new Map([[date, summary]]);
    view.monthCache.set(view._monthKey(view.displayMonth), days);
    view._openNote = vi.fn();
    view.plugin.openMoodPicker = vi.fn();
    view.render();
    return { view, days, cell: () => cellOf(view, date) };
  }
  function key(target, value) {
    return target.dispatchEvent(new document.defaultView.KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }));
  }
  function pointer(target, type, id = 1, x = 0, primary = true) {
    const event = new target.ownerDocument.defaultView.Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, { pointerId: id, clientX: x, clientY: 1, isPrimary: primary, button: 0 });
    target.dispatchEvent(event);
  }

  it('delegates context actions to the painted primary entry and separates them from desktop opening', async () => {
    const { view, cell, days } = setup();
    view.plugin.toggleJournalFavorite = vi.fn();
    view.plugin.openJournalPhotoLightbox = vi.fn();
    const context = el => {
      el.dispatchEvent(new document.defaultView.MouseEvent('pointerdown', { bubbles: true, button: 2 }));
      el.dispatchEvent(new document.defaultView.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
      return shownMenus.at(-1).items;
    };
    const before = cell();
    expect(context(before).map(row => row.title)).toEqual(['Open journal', 'Record mood', 'Favorite', 'View this day in the timeline']);
    expect(view._openNote).not.toHaveBeenCalled();
    const primary = { ...summary.entries[0], date, favorite: true, attachments: ['a.jpg', 'b.jpg'] };
    days.set(date, { ...summary, entries: [primary, summary.entries[1]] });
    view.render();
    expect(cell()).not.toBe(before);
    const updated = context(cell());
    expect(updated.map(row => row.title)).toContain('Remove from favorites');
    days.set(date, { ...summary, entries: [{ ...primary }] });
    view.render();
    updated.find(row => row.title === 'Remove from favorites').handler();
    updated.find(row => row.title === 'Change cover photo').handler();
    await Promise.resolve();
    expect(view.plugin.toggleJournalFavorite.mock.calls[0][1]).toBe(primary);
    expect(view.plugin.openJournalPhotoLightbox.mock.calls[0][0]).toBe(primary);
    expect(context(cellOf(view, other)).map(row => row.title)).toEqual(['Create journal for this day', 'Record mood']);
    expect(view._openNote).not.toHaveBeenCalled();
  });

  it('keeps the chooser for the painted date through cache eviction and updates same-count menu rows', () => {
    const { view, cell, days } = setup();
    const first = cell();
    view.monthCache.clear();
    key(first, 'Enter');
    expect(view._openNote).not.toHaveBeenCalled();
    expect(shownMenus[0].items.map(row => row.title)).toEqual(['First', 'Second']);
    days.set(date, { ...summary, entries: [summary.entries[0], { path: 'c.md', title: 'Updated' }] });
    view.monthCache.set(view._monthKey(view.displayMonth), days);
    view.render();
    expect(cell()).toBe(first);
    key(cell(), ' ');
    expect(shownMenus[1].items.map(row => row.title)).toEqual(['First', 'Updated']);
    shownMenus[1].items[1].handler();
    expect(view._openNote.mock.calls).toEqual([[date, 'c.md']]);
  });

  it.each([false, true])('claims mood presses and opens only on click (coarse=%s)', (coarsePointer) => {
    const { view, cell } = setup();
    view.plugin.capabilities.coarsePointer = coarsePointer;
    view.render();
    const button = cell().querySelector('button');
    const dot = button.firstElementChild;
    const bubbled = vi.fn();
    view.contentEl.addEventListener('pointerdown', bubbled);
    pointer(dot, 'pointerdown');
    expect(bubbled).not.toHaveBeenCalled();
    expect(view.plugin.openMoodPicker).not.toHaveBeenCalled();
    expect(view._openNote).not.toHaveBeenCalled();
    expect(shownMenus).toHaveLength(0);
    pointer(dot, 'pointerup');
    expect(view.plugin.openMoodPicker).not.toHaveBeenCalled();
    expect(view._openNote).not.toHaveBeenCalled();
    expect(shownMenus).toHaveLength(0);
    expect(key(button, 'Enter')).toBe(true);
    expect(key(button, ' ')).toBe(true);
    expect(view.plugin.openMoodPicker).not.toHaveBeenCalled();
    dot.click();
    expect(view.plugin.openMoodPicker.mock.calls).toEqual([['a.md', { allowDateSelection: true, ensureFile: false }]]);
    expect(shownMenus).toHaveLength(0);
    expect(view._openNote).not.toHaveBeenCalled();
  });

  it('does not redirect a touch to a secondary press or keyboard activation and cancels on drag or redraw', () => {
    const { view, cell } = setup();
    view.plugin.capabilities.coarsePointer = true;
    view.render();
    const target = cellOf(view, other);
    const up = () => pointer(document.body, 'pointerup');
    pointer(target, 'pointerdown');
    pointer(cell(), 'pointerdown', 2, 0, false);
    key(cell(), 'Enter');
    up();
    expect(shownMenus).toHaveLength(1);
    expect(view._openNote.mock.calls).toEqual([[other, undefined]]);
    pointer(target, 'pointerdown');
    pointer(document.body, 'pointermove', 1, 20);
    up();
    pointer(target, 'pointerdown');
    view.render();
    up();
    expect(view._openNote).toHaveBeenCalledOnce();
  });

  it('reuses only unchanged dates, updates mood, count, paths, classes and drops hidden or previous months', () => {
    const { view, days, cell } = setup();
    const first = cell();
    const neighbour = cellOf(view, other);
    days.set(date, { ...summary, primaryEntryPath: 'b.md', mood: { score: 2 } });
    view.render();
    expect(cell()).not.toBe(first);
    expect(cellOf(view, other)).toBe(neighbour);
    expect(cell().querySelector('.mood-2').dataset.moodPath).toBe('b.md');
    expect(cell().querySelector('.cal-entry-count').textContent).toBe('+1');
    view.activeDate = date;
    view.plugin.settings.showCalendarEntryCount = false;
    view.render();
    expect(cell().classList.contains('cal-active')).toBe(true);
    expect(cell().querySelector('.cal-entry-count')).toBeNull();
    daylineDate = () => date;
    view.render();
    expect(cell().classList.contains('cal-active')).toBe(false);
    expect(cell().classList.contains('cal-today')).toBe(true);
    const label = cell().getAttribute('aria-label');
    view.plugin.settings.displayLanguage = 'zh';
    view.render();
    expect(cell().getAttribute('aria-label')).not.toBe(label);
    view.plugin.journalIndex.isReady = false;
    view.render();
    expect(cell()).toBeNull();
    view.plugin.journalIndex.isReady = true;
    view.render();
    expect(cellOf(view, other)).not.toBe(neighbour);
    view.displayMonth = new Date(2026, 8, 1);
    view.render();
    expect(cell()).toBeNull();
    expect(cellOf(view, '2026-09-05').querySelector('.cal-day-num').textContent).toBe('5');
    expect(view.contentEl.querySelectorAll('.cal-day-num')).toHaveLength(30);
  });

  it('refreshes live weather SVG, temperature, units and accessible text without an index change', () => {
    const { view, cell } = setup();
    view.plugin.settings.showCalendarWeatherBadge = true;
    const snap = { temperature: 12, units: 'metric' };
    view.weather.hasCachedSnapshot = () => true;
    view.weather.getCachedSnapshot = () => snap;
    view.render();
    const glyph = cell().querySelector('svg circle');
    expect(glyph).toBeTruthy();
    view.render();
    expect(cell().querySelector('svg circle')).toBe(glyph);
    Object.assign(snap, { badge: 'badge-rain.svg', temperature: 55, units: 'imperial' });
    view.render();
    const badge = cell().querySelector('.cal-weather-badge.rain');
    expect(badge.querySelector('svg path')).toBeTruthy();
    expect(badge.title).toContain('55°F');
    expect(badge.getAttribute('aria-label')).toContain('55°F');
    view.weather.hasCachedSnapshot = () => false;
    view.render();
    expect(cell().querySelector('.cal-weather-badge')).toBeNull();
  });

  it('rebuilds covers and ignores superseded completions, keeping overlay and focus behavior local', async () => {
    const { view, cell, days } = setup();
    const pending = deferred();
    view.mediaService = { loadFirstCover: vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue({ url: 'new.jpg' }) };
    view._onMediaEnter = vi.fn();
    const cover = { kind: 'image', normalizedLink: 'old.jpg' };
    days.set(date, { ...summary, cover });
    view.render();
    const old = cell().querySelector('.cal-day-bg');
    days.set(date, { ...summary, cover: { ...cover, normalizedLink: 'new.jpg' } });
    view.plugin.settings.showExif = true;
    view.render();
    await flush();
    const bg = cell().querySelector('.cal-day-bg');
    expect(bg).not.toBe(old);
    expect(bg.style.backgroundImage).toContain('new.jpg');
    expect(cell().querySelectorAll('.cal-day-overlay')).toHaveLength(1);
    expect(cell().classList.contains('cal-has-media-tip')).toBe(true);
    pending.resolve({ url: 'old.jpg' });
    await flush();
    expect(old.style.backgroundImage).toBe('');
    expect(bg.style.backgroundImage).toContain('new.jpg');
    bg.focus();
    expect(bg.getAttribute('aria-label')).toContain(date);
    expect(view._onMediaEnter.mock.calls[0][1].normalizedLink).toBe('new.jpg');
    bg.blur();
    expect(bg.hasAttribute('aria-label')).toBe(false);
    phoneLayout = true;
    view.plugin.capabilities = { coarsePointer: true, isMobile: true };
    view._resolveImmediateImageResource = () => 'direct.jpg';
    view.render();
    const image = cell().querySelector('img');
    expect(image.getAttribute('src')).toBe('direct.jpg');
    expect(image.hasAttribute('tabindex')).toBe(false);
    expect(image.getAttribute('aria-hidden')).toBe('true');
    image.dispatchEvent(new document.defaultView.Event('load'));
    expect(image.classList.contains('is-loaded')).toBe(true);
    image.dispatchEvent(new document.defaultView.Event('error'));
    expect(cell().classList.contains('cal-no-image')).toBe(true);
    expect(image.hasAttribute('src')).toBe(false);
    view.render();
    expect(cell().querySelector('img').getAttribute('src')).toBe('direct.jpg');
    image.dispatchEvent(new document.defaultView.Event('load'));
    expect(cell().querySelector('img').classList.contains('is-loaded')).toBe(false);
    days.delete(date);
    view.render();
    expect(cell().querySelector('.cal-day-overlay')).toBeNull();
    expect(cell().querySelector('.cal-day-bg')).toBeNull();
  });

  it('restores nested focus and uses current chooser titles even when a text-only edit skips painting', () => {
    const { view, cell } = setup();
    cell().querySelector('button').focus();
    view.render();
    expect(document.activeElement).toBe(cell().querySelector('button'));
    view.plugin.journalIndex.getEntry = path => path === 'b.md' ? { date, path, title: 'Renamed' } : undefined;
    key(cell(), 'Enter');
    expect(shownMenus[0].items[1].title).toBe('Renamed');
    view.plugin.settings.showCalendarMood = false;
    view.render();
    expect(document.activeElement).toBe(cell());
  });

  it('disposes grid bindings and pending window gestures on load failure and close', () => {
    const { view, cell } = setup();
    view.plugin.capabilities.coarsePointer = true;
    view.render();
    const old = cell();
    const host = document.defaultView;
    const remove = vi.spyOn(host, 'removeEventListener');
    pointer(old, 'pointerdown');
    view.journalIndexError = new Error('index unavailable');
    view.render();
    expect(remove.mock.calls.map(([type]) => type)).toEqual(expect.arrayContaining(['pointermove', 'pointerup', 'pointercancel', 'blur']));
    key(old, 'Enter');
    expect(shownMenus).toHaveLength(0);
    view.journalIndexError = null;
    view.render();
    const grid = cell().parentElement;
    view._bindGridDelegation(grid);
    view._bindGridDelegation(grid);
    cell().querySelector('button').click();
    expect(view.plugin.openMoodPicker).toHaveBeenCalledOnce();
    pointer(cell(), 'pointerdown');
    view._hostPositionMarkers = new Set();
    view._disposeNoteMediaInstrumentation = vi.fn();
    view._removeAllOverlaysFromViews = vi.fn();
    view.onClose();
    pointer(document.body, 'pointerup');
    key(cell(), 'Enter');
    cell().querySelector('button').click();
    expect(shownMenus).toHaveLength(0);
    expect(view.plugin.openMoodPicker).toHaveBeenCalledOnce();
  });
});

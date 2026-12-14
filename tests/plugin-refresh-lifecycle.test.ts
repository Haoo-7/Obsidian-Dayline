// @ts-nocheck
// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import moment from 'moment';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as calendarDisplay from '../src/calendar-display';
import * as dateUtils from '../src/date-utils';
import * as dailyNote from '../src/daily-note';
import * as heicThumbStore from '../src/heic-thumb-store';
import * as i18n from '../src/i18n';
import * as markdownEmbed from '../src/markdown-embed';
import * as mediaLinks from '../src/media-links';
import * as noteMediaPress from '../src/note-media-press';
import * as onThisDayEntry from '../src/on-this-day-entry';
import * as viewVisibility from '../src/view-visibility-controller';
import * as weatherCache from '../src/weather-cache';
import { subscribeJournalMetadataRefresh } from '../src/journal-metadata-refresh';
import * as daylineMobile from '../src/dayline-mobile';
import { JournalTimelineView, JOURNAL_TIMELINE_VIEW } from '../src/journal-timeline-view';
import { MediaService } from '../src/media-service';
import { PreviewCache } from '../src/preview-cache';
import { buildGalleryModel, collectJournalPhotos } from '../src/journal-gallery';
import { MediaLightboxModal } from '../src/media-lightbox-modal';
import * as timelineFilters from '../src/journal-timeline-filters';
import * as journalIndexModule from '../src/journal-index';
import { JournalIndex } from '../src/journal-index';
import { RandomMemoryDeck, collectRandomMemoryCandidates } from '../src/random-memory';

vi.mock('obsidian', () => ({
  ItemView: class {
    contentEl = document.body.appendChild(document.createElement('div'));
    containerEl = this.contentEl;
  },
  TFile: class {},
  Notice: class { constructor(message) { noticeMessages.push(message); } },
  Modal: class {
    modalEl = createDiv();
    titleEl = this.modalEl.createDiv();
    contentEl = this.modalEl.createDiv();
    scope = { register() {} };
    setTitle() {}
  },
  setIcon() {},
}));

/* ------------------------------------------------------------------------ *
 * Minimal Obsidian harness (same pattern as tests/dayline-mobile.test.ts):
 * src/plugin.ts is CommonJS + TypeScript, so it is transpiled and evaluated
 * with a stub `require` that supplies the pure modules and a fake host.
 * ------------------------------------------------------------------------ */

const noticeMessages: string[] = [];

class HarnessPlugin {}
class HarnessItemView {}
class HarnessTFile {
  constructor(path: string) {
    this.path = path;
    this.extension = String(path).split('.').pop();
  }
  get name() { return String(this.path).split('/').pop(); }
}
class HarnessModal {}
class HarnessMenu {}
class HarnessNotice {
  constructor(message: unknown) {
    noticeMessages.push(String(message));
  }
}

const obsidianStub = {
  Plugin: HarnessPlugin,
  ItemView: HarnessItemView,
  TFile: HarnessTFile,
  Modal: HarnessModal,
  Menu: HarnessMenu,
  Notice: HarnessNotice,
  setIcon: () => undefined,
  Platform: { isMobile: false, isPhone: false, isDesktop: true },
  normalizePath: (path: string) => String(path).replace(/\\/g, '/').replace(/\/{2,}/g, '/'),
};

let transpiledPluginSource: string | null = null;
function pluginModuleSource(): string {
  if (transpiledPluginSource === null) {
    const source = readFileSync(join(process.cwd(), 'src/plugin.ts'), 'utf8');
    transpiledPluginSource = ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
  }
  return transpiledPluginSource;
}

function loadPluginClass(overrides: Record<string, unknown> = {}): any {
  const module = { exports: {} as { default?: unknown } };
  const requireStub = (id: string) => {
    if (Object.prototype.hasOwnProperty.call(overrides, id)) return overrides[id];
    if (id === 'obsidian') return obsidianStub;
    if (id === './i18n') return i18n;
    if (id === './date-utils') return dateUtils;
    if (id === './daily-note') return dailyNote;
    if (id === './markdown-embed') return markdownEmbed;
    if (id === './media-links') return mediaLinks;
    if (id === './calendar-display') return calendarDisplay;
    if (id === './on-this-day-entry') return onThisDayEntry;
    if (id === './view-visibility-controller') return viewVisibility;
    if (id === './weather-cache') return weatherCache;
    if (id === './heic-thumb-store') return heicThumbStore;
    if (id === './note-media-press') return noteMediaPress;
    if (id.endsWith('?raw')) return '';
    return {};
  };
  const evaluate = new Function('require', 'module', 'exports', pluginModuleSource());
  evaluate(requireStub, module, module.exports);
  return module.exports.default;
}

function makePlugin(overrides: Record<string, unknown> = {}, settings: Record<string, unknown> = {}): any {
  const plugin: any = Object.create(loadPluginClass(overrides).prototype);
  plugin.settings = { dailyFolder: 'Daily', ...settings };
  plugin.app = { workspace: { getLeavesOfType: () => [] } };
  return plugin;
}

async function flush() {
  for (let index = 0; index < 6; index++) await Promise.resolve();
}

const DAY_MS = 24 * 60 * 60 * 1000;

beforeEach(() => {
  noticeMessages.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (window as any).moment;
});

/* ------------------------------------------------------------------------ *
 * P-13: daily-note template tokens and concurrent creation
 * ------------------------------------------------------------------------ */

function templateHost() {
  const templatePath = 'Templates/Daily.md';
  const templateFile = new HarnessTFile(templatePath);
  templateFile.content = 'date={{date}} title={{title}} month={{date:YYYY/MM}} time={{time:HH:mm}}';
  const files = new Map<string, any>([[templatePath, templateFile]]);
  const created = new Map<string, string>();

  const app = {
    vault: {
      getAbstractFileByPath: (path: string) => files.get(path) || null,
      createFolder: vi.fn(async () => undefined),
      read: vi.fn(async (file: any) => file.content),
      create: vi.fn(async (path: string, content: string) => {
        if (files.has(path)) throw new Error('File already exists.');
        const file = new HarnessTFile(path);
        file.content = content;
        files.set(path, file);
        created.set(path, content);
        return file;
      }),
    },
    internalPlugins: { getPluginById: () => ({ instance: { options: { template: templatePath } } }) },
    plugins: { getPlugin: () => null },
  };
  return { app, created, files };
}

function installFakeMoment() {
  (window as any).moment = vi.fn((input?: string, format?: string) => {
    const date = typeof input === 'string'
      ? new Date(`${input}T12:00:00`)
      : new Date('2026-08-05T09:30:00');
    return {
      isValid: () => !Number.isNaN(date.getTime()),
      format: (pattern?: string) => {
        if (pattern === 'YYYY/MM') return '2026/08';
        if (pattern === 'HH:mm') return '09:30';
        return '2026-08-05';
      },
    };
  });
}

describe('daily-note template tokens (P-13)', () => {
  it('creates and reuses a custom nested note with its independently selected template', async () => {
    window.moment = moment;
    const host = templateHost();
    const plugin = makePlugin({}, {
      dailyFolder: 'Custom', dailyNoteFormat: 'YY/MM/DD [entry]', dailyNoteTemplate: 'Templates/Local',
    });
    const template = new HarnessTFile('Templates/Local.md');
    template.content = 'Local {{date}} {{title}}';
    host.files.set(template.path, template);
    plugin.app = host.app;

    const file = await plugin.createDailyNoteForDate('2026-11-03');

    expect(file.path).toBe('Custom/26/11/03 entry.md');
    expect(file.content).toBe('Local 2026-11-03 03 entry');
    expect(await plugin.createDailyNoteForDate('2026-11-03')).toBe(file);
    expect(host.created.size).toBe(1);
    expect(plugin._dailyNoteDateForPath(file.path)).toBe('2026-11-03');
  });

  it('creates an empty note when the custom template is explicitly cleared', async () => {
    const host = templateHost();
    const plugin = makePlugin({}, { dailyNoteTemplate: '' });
    plugin.app = host.app;
    const file = await plugin.createDailyNoteForDate('2026-11-03');
    expect(file.content).toBe('');
    expect(host.app.vault.read).not.toHaveBeenCalled();
  });

  it('reuses the official nested daily note instead of creating a duplicate', async () => {
    window.moment = moment;
    const host = templateHost();
    const existing = new HarnessTFile('Official/2026/10/2026-10-21.md');
    host.files.set(existing.path, existing);
    host.app.internalPlugins.getPluginById = () => ({
      enabled: true,
      instance: { options: { folder: 'Official', format: 'YYYY/MM/YYYY-MM-DD' } },
    });
    const plugin = makePlugin({}, { followDailyNotes: true });
    plugin.app = host.app;

    expect(await plugin.createDailyNoteForDate('2026-10-21')).toBe(existing);
    expect(host.created.size).toBe(0);
  });

  it('substitutes time and formatted date tokens through window.moment', async () => {
    installFakeMoment();
    const host = templateHost();
    const plugin = makePlugin();
    plugin.app = host.app;

    await plugin.createDailyNoteForDate('2026-08-05');

    expect(host.created.get('Daily/2026-08-05.md')).toBe(
      'date=2026-08-05 title=2026-08-05 month=2026/08 time=09:30',
    );
  });

  it('creates a formatted filename with the selected date and actual title in its template', async () => {
    window.moment = moment;
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-02T09:30:00'));
    const host = templateHost();
    host.app.internalPlugins.getPluginById = () => ({
      enabled: true,
      instance: { options: { folder: 'Official', format: 'YYYY/MM/DD [entry]', template: 'Templates/Daily' } },
    });
    const plugin = makePlugin({}, { followDailyNotes: true });
    plugin.app = host.app;

    const [first, second] = await Promise.all([
      plugin.createDailyNoteForDate('2026-10-21'),
      plugin.createDailyNoteForDate('2026-10-21'),
    ]);

    expect(first.path).toBe('Official/2026/10/21 entry.md');
    expect(second).toBe(first);
    expect(host.created.size).toBe(1);
    expect(host.app.vault.createFolder).toHaveBeenCalledWith('Official/2026/10');
    expect(first.content).toBe('date=2026-10-21 title=21 entry month=2026/10 time=09:30');
  });

  it('creates one file when two callers request the same date concurrently', async () => {
    const host = templateHost();
    const plugin = makePlugin();
    plugin.app = host.app;

    const first = plugin.createDailyNoteForDate('2026-08-05');
    const second = plugin.createDailyNoteForDate('2026-08-05');
    const [firstFile, secondFile] = await Promise.all([first, second]);

    expect(host.app.vault.create).toHaveBeenCalledTimes(1);
    expect(firstFile).toBe(secondFile);
    expect(firstFile).toBeInstanceOf(HarnessTFile);
  });

  it('passes the actual parent and filename to Templater', async () => {
    window.moment = moment;
    const host = templateHost();
    host.app.internalPlugins.getPluginById = () => ({
      enabled: true,
      instance: { options: { folder: '', format: 'YYYY/MM/DD [entry]', template: 'Templates/Daily' } },
    });
    const createFromTemplate = vi.fn(async (_template, folder, title) => {
      return host.app.vault.create(`${folder}/${title}.md`, 'Templater result');
    });
    host.app.plugins.getPlugin = () => ({ templater: { create_new_note_from_template: createFromTemplate } });
    const plugin = makePlugin({}, { followDailyNotes: true });
    plugin.app = host.app;

    const file = await plugin.createDailyNoteForDate('2026-10-21');

    expect(file.path).toBe('2026/10/21 entry.md');
    expect(file.content).toBe('Templater result');
    expect(createFromTemplate).toHaveBeenCalledWith(host.files.get('Templates/Daily.md'), '2026/10', '21 entry', false);
    expect(host.created.size).toBe(1);
  });

  it('blocks direct creation when following a disabled core plugin', async () => {
    const host = templateHost();
    const plugin = makePlugin({}, { followDailyNotes: true });
    plugin.app = host.app;

    await expect(plugin.createDailyNoteForDate('2026-10-21')).rejects.toThrow(i18n.t(plugin.settings, 'sourceDailyUnavailable'));
    expect(host.created.size).toBe(0);
    expect(host.app.vault.createFolder).not.toHaveBeenCalled();
  });

  it('keeps the actual file returned by Templater instead of creating another copy', async () => {
    const host = templateHost();
    host.app.plugins.getPlugin = () => ({ templater: {
      create_new_note_from_template: async () => host.app.vault.create('Daily/2026-08-05-renamed.md', 'Templater renamed'),
    } });
    const plugin = makePlugin();
    plugin.app = host.app;

    const file = await plugin.createDailyNoteForDate('2026-08-05');

    expect(file.path).toBe('Daily/2026-08-05-renamed.md');
    expect(host.created.size).toBe(1);
  });

  it('does not remind about an existing official note while the ready index still has the previous configuration', () => {
    window.moment = moment;
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-02T21:30:00Z'));
    const host = templateHost();
    const path = 'Official/2026/11/02 entry.md';
    host.files.set(path, new HarnessTFile(path));
    host.app.internalPlugins.getPluginById = () => ({
      enabled: true, instance: { options: { folder: 'Official', format: 'YYYY/MM/DD [entry]' } },
    });
    const plugin = makePlugin({}, { followDailyNotes: true, weatherTimezone: 'UTC', reminderEnabled: true, reminderHour: 21 });
    plugin.app = host.app;
    plugin.journalIndex = { isReady: true, getEntries: () => [] };

    plugin._maybeRemind();

    expect(noticeMessages).toEqual([]);
  });
});

describe('official daily-note mood targets', () => {
  function moodHost() {
    window.moment = moment;
    const host = templateHost();
    const core = {
      enabled: true,
      instance: { options: { folder: 'Official', format: 'YYYY/MM/DD [entry]', template: 'Templates/Daily' } },
    };
    host.app.internalPlugins.getPluginById = () => core;
    let options;
    const plugin = makePlugin({
      './mood-picker-modal': {
        MoodPickerModal: class {
          constructor(_app, value) { options = value; }
          open() {}
        },
      },
    }, { followDailyNotes: true });
    plugin.app = host.app;
    plugin.journalIndex = { getEntries: () => [], refreshFile: vi.fn(async () => undefined) };
    plugin.moodStore = { get: () => undefined, getCustomLabels: () => [], set: vi.fn(async () => undefined) };
    return { ...host, plugin, core, picker: () => options };
  }

  it('shows the selected native date before the note is indexed', async () => {
    const host = moodHost();
    await host.plugin.openMoodPicker('Official/2026/10/21 entry.md', { ensureFile: false });

    expect(host.picker().date).toBe('2026-10-21');
    expect(host.created.size).toBe(0);
  });

  it('creates the selected custom-format note when saving a mood without core Daily Notes', async () => {
    const host = moodHost();
    Object.assign(host.plugin.settings, {
      followDailyNotes: false, dailyFolder: 'Custom', dailyNoteFormat: 'YY/MM/DD [entry]', dailyNoteTemplate: '',
    });
    host.core.enabled = false;
    await host.plugin.openMoodPicker('Custom/26/11/03 entry.md', { ensureFile: false });
    expect(host.picker().date).toBe('2026-11-03');
    const next = await host.picker().onDateChange('2026-11-04');
    expect(next.filePath).toBe('Custom/26/11/04 entry.md');
    await host.picker().onSave({ filePath: next.filePath, score: 3, labels: [] });
    expect(host.created.get(next.filePath)).toBe('');
    expect(host.plugin.moodStore.set).toHaveBeenCalledWith(next.filePath, 3, [], host.plugin.settings, undefined);
    expect(host.plugin.journalIndex.refreshFile).toHaveBeenCalledWith(next.filePath, host.plugin.settings);
  });

  it.each(['disabled', 'changed'])('blocks stale new mood targets after official settings are %s', async (change) => {
    const host = moodHost();
    const path = 'Official/2026/10/21 entry.md';
    await host.plugin.openMoodPicker(path, { ensureFile: false });
    if (change === 'disabled') host.core.enabled = false;
    else host.core.instance.options.folder = 'Moved';

    await expect(host.picker().onSave({ filePath: path, score: 3, labels: [] })).rejects.toThrow(
      i18n.t(host.plugin.settings, change === 'disabled' ? 'sourceDailyUnavailable' : 'sourceDailyInvalidPath'),
    );
    expect(host.created.size).toBe(0);
    expect(host.plugin.moodStore.set).not.toHaveBeenCalled();
  });

  it('switches the mood date and saves to the same templated native note', async () => {
    const host = moodHost();
    await host.plugin.openMoodPicker('Official/2026/10/21 entry.md', { ensureFile: false });
    const next = await host.picker().onDateChange('2026-10-22');
    expect(next.filePath).toBe('Official/2026/10/22 entry.md');
    expect(host.created.size).toBe(0);

    await host.picker().onSave({ filePath: next.filePath, score: 3, labels: ['calm'], note: 'A day' });

    expect(host.created.get(next.filePath)).toContain('date=2026-10-22 title=22 entry');
    expect(host.created.size).toBe(1);
    expect(host.plugin.moodStore.set).toHaveBeenCalledWith(next.filePath, 3, ['calm'], host.plugin.settings, 'A day');
    expect(host.plugin.journalIndex.refreshFile).toHaveBeenCalledWith(next.filePath, host.plugin.settings);
  });

  it('keeps an existing external note editable when the core plugin is disabled', async () => {
    const host = moodHost();
    const file = new HarnessTFile('Imported/old-entry.md');
    host.files.set(file.path, file);
    host.core.enabled = false;
    await host.plugin.openMoodPicker(file.path, { ensureFile: false });

    await host.picker().onSave({ filePath: file.path, score: 2, labels: [] });

    expect(host.created.size).toBe(0);
    expect(host.plugin.moodStore.set).toHaveBeenCalledWith(file.path, 2, [], host.plugin.settings, undefined);
  });
});

/* ------------------------------------------------------------------------ *
 * P-16: silent commands and frozen command names
 * ------------------------------------------------------------------------ */

describe('localized commands (P-16)', () => {
  it('shows a Notice when the weather command has no calendar view open', async () => {
    const plugin = makePlugin({}, { weatherEnabled: true, weatherLatitude: '1', weatherLongitude: '2' });
    plugin.app = { workspace: { getLeavesOfType: () => [] } };

    await plugin.refreshActiveWeather();

    expect(noticeMessages).toEqual([i18n.t(plugin.settings, 'calendarViewRequired')]);
  });

  it('shows a Notice when On This Day has no calendar view open', () => {
    const plugin = makePlugin();
    plugin.app = { workspace: { getLeavesOfType: () => [] } };

    plugin.openOnThisDay(8, 5);

    expect(noticeMessages).toEqual([i18n.t(plugin.settings, 'calendarViewRequired')]);
  });

  it('refreshes command names after a language change instead of needing a restart', async () => {
    const plugin = makePlugin();
    plugin._localizedCommands = {
      refreshWeather: { name: 'stale' },
      openOnThisDay: { name: 'stale' },
    };
    plugin.settings.displayLanguage = 'zh';
    plugin.moodStore = { configure: vi.fn() };
    plugin._enqueueDataWrite = vi.fn(async () => undefined);

    await plugin.saveSettings();

    expect(plugin._localizedCommands.refreshWeather.name).toBe(i18n.t(plugin.settings, 'refreshWeather'));
    expect(plugin._localizedCommands.openOnThisDay.name).toBe(i18n.t(plugin.settings, 'openOnThisDay'));
    expect(plugin._localizedCommands.refreshWeather.name).toBe('刷新当前日期天气');
  });
});

/* ------------------------------------------------------------------------ *
 * P-17: duplicate work
 * ------------------------------------------------------------------------ */

describe('duplicate refresh work (P-17)', () => {
  it('refreshes the journal index once for a markdown save (modify no longer duplicates changed)', async () => {
    const plugin = makePlugin();
    plugin.journalIndex = { refreshFile: vi.fn(async () => undefined) };
    const changedHandlers: Array<(file: unknown) => Promise<void>> = [];
    subscribeJournalMetadataRefresh({
      metadataCache: {
        on: (_event: string, handler: (file: unknown) => Promise<void>) => {
          changedHandlers.push(handler);
          return {};
        },
      },
      registerEvent: () => undefined,
      journalIndex: plugin.journalIndex,
      getSettings: () => plugin.settings,
      onError: () => undefined,
    });
    const file = new HarnessTFile('Daily/2026-08-05.md');

    plugin._handleVaultModify(file);
    for (const handler of changedHandlers) await handler(file);

    expect(plugin.journalIndex.refreshFile).toHaveBeenCalledTimes(1);
  });

  it('lets the index subscription own the calendar redraw after a title save', async () => {
    const file = new HarnessTFile('Daily/2026-08-05.md');
    const renders: string[] = [];
    const plugin = makePlugin();
    plugin.app = {
      workspace: { getLeavesOfType: () => [] },
      vault: { getAbstractFileByPath: () => file },
      fileManager: { processFrontMatter: vi.fn(async (_file: unknown, mutate: (frontmatter: any) => void) => mutate({})) },
    };
    plugin.journalIndex = {
      resolveSources: () => [{ path: 'Daily' }],
      refreshFile: vi.fn(async () => { renders.push('index'); }),
    };
    plugin.refreshJournalViews = vi.fn(() => { renders.push('views'); });

    await plugin.saveJournalTitle('Daily/2026-08-05.md', 'Hello');

    expect(plugin.journalIndex.refreshFile).toHaveBeenCalledWith('Daily/2026-08-05.md', plugin.settings);
    expect(renders).toEqual(['index']);
  });
});

/* ------------------------------------------------------------------------ *
 * M-05: a note recreated at a tombstoned path must expose its mood again
 * ------------------------------------------------------------------------ */

describe('stale mood tombstones (M-05)', () => {
  it('clears the tombstone for a markdown note created at that path', async () => {
    const plugin = makePlugin();
    const clearStaleTombstone = vi.fn(async () => false);
    plugin.moodStore = { clearStaleTombstone };
    plugin.journalIndex = { refreshFile: vi.fn(async () => undefined) };
    const file = new HarnessTFile('Daily/2026-08-05.md');
    file.stat = { ctime: 12345 };

    plugin._handleJournalCreate(file);
    await flush();

    expect(clearStaleTombstone).toHaveBeenCalledWith('Daily/2026-08-05.md', 12345);
    expect(plugin.journalIndex.refreshFile).not.toHaveBeenCalled();
  });

  it('republishes the journal entry when the tombstone actually blocked a mood', async () => {
    const plugin = makePlugin();
    plugin.moodStore = { clearStaleTombstone: vi.fn(async () => true) };
    plugin.journalIndex = { refreshFile: vi.fn(async () => undefined) };
    const file = new HarnessTFile('Daily/2026-08-05.md');
    file.stat = { ctime: 12345 };

    plugin._handleJournalCreate(file);
    await flush();

    expect(plugin.journalIndex.refreshFile).toHaveBeenCalledWith('Daily/2026-08-05.md', plugin.settings);
  });
});

/* ------------------------------------------------------------------------ *
 * A sync engine that replaces a note fires delete (mood -> orphans) then
 * create; the create must put the mood back instead of hiding it in the
 * recovery list until the user restores it by hand.
 * ------------------------------------------------------------------------ */

describe('mood orphan auto-recovery on note create', () => {
  it('restores the orphaned mood and republishes the entry after a sync-style replace', async () => {
    const plugin = makePlugin();
    const autoRecoverOrphan = vi.fn(async () => true);
    plugin.moodStore = {
      clearStaleTombstone: vi.fn(async () => false),
      autoRecoverOrphan,
    };
    plugin.journalIndex = { refreshFile: vi.fn(async () => undefined) };
    const file = new HarnessTFile('Daily/2026-08-05.md');
    file.stat = { ctime: 12345 };

    plugin._handleJournalCreate(file);
    await flush();

    expect(autoRecoverOrphan).toHaveBeenCalledWith('Daily/2026-08-05.md', 12345);
    expect(plugin.journalIndex.refreshFile).toHaveBeenCalledWith('Daily/2026-08-05.md', plugin.settings);
  });

  it('does not republish when neither the tombstone nor an orphan changed', async () => {
    const plugin = makePlugin();
    plugin.moodStore = {
      clearStaleTombstone: vi.fn(async () => false),
      autoRecoverOrphan: vi.fn(async () => false),
    };
    plugin.journalIndex = { refreshFile: vi.fn(async () => undefined) };
    const file = new HarnessTFile('Daily/2026-08-05.md');
    file.stat = { ctime: 12345 };

    plugin._handleJournalCreate(file);
    await flush();

    expect(plugin.journalIndex.refreshFile).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------------ *
 * W-04: the weather cache is the only copy of backfilled history
 * ------------------------------------------------------------------------ */

describe('weather cache pruning (W-04)', () => {
  it('keeps a 100-day-old backfilled entry when settings load', async () => {
    const plugin = makePlugin();
    const fetchedAt = new Date(Date.now() - 100 * DAY_MS).toISOString();
    plugin.loadData = async () => ({
      weatherCache: { '2026-01-01': { date: '2026-01-01', fetchedAt, temperature: 4, units: 'metric' } },
    });

    await plugin.loadSettings();

    expect(plugin.weatherCache['2026-01-01']).toBeTruthy();
  });
});

/* ------------------------------------------------------------------------ *
 * U-07: a fresh install follows the system language
 * ------------------------------------------------------------------------ */

describe('fresh-install display language (U-07)', () => {
  it('defaults a fresh install to system and keeps a stored value', async () => {
    const fresh = makePlugin();
    fresh.loadData = async () => null;
    await fresh.loadSettings();
    expect(fresh.settings.displayLanguage).toBe('system');

    const empty = makePlugin();
    empty.loadData = async () => ({});
    await empty.loadSettings();
    expect(empty.settings.displayLanguage).toBe('system');

    const existing = makePlugin();
    existing.loadData = async () => ({ displayLanguage: 'ja' });
    await existing.loadSettings();
    expect(existing.settings.displayLanguage).toBe('ja');

    const legacy = makePlugin();
    legacy.loadData = async () => ({ weatherLanguage: 'zh' });
    await legacy.loadSettings();
    expect(legacy.settings.displayLanguage).toBe('zh');
  });
});

/* ------------------------------------------------------------------------ *
 * M-01: surface the read-only mood metadata state
 * ------------------------------------------------------------------------ */

describe('read-only mood metadata surfacing (M-01)', () => {
  it('shows a localized upgrade Notice and keeps read-only mood writes out', async () => {
    const opened: string[] = [];
    const plugin = makePlugin({
      './mood-picker-modal': {
        MoodPickerModal: class { open() { opened.push('picker'); } },
        MoodRecoveryModal: class { open() { opened.push('recovery'); } },
      },
    });
    plugin.moodStore = { readOnly: true, deleteRecord: vi.fn(async () => true) };
    plugin.journalIndex = { getEntries: () => [] };
    plugin._ensureMoodJournalFile = vi.fn();

    expect(plugin._warnIfMoodStoreReadOnly()).toBe(true);
    expect(noticeMessages).toEqual([i18n.t(plugin.settings, 'moodMetadataReadOnly')]);

    await plugin.openMoodPicker('Daily/2026-08-05.md', { ensureFile: true });
    expect(plugin._ensureMoodJournalFile).not.toHaveBeenCalled();
    expect(opened).toEqual([]);
    expect(noticeMessages).toHaveLength(2);

    await expect(plugin.deleteMoodRecord('Daily/2026-08-05.md')).resolves.toBe(false);
    expect(plugin.moodStore.deleteRecord).not.toHaveBeenCalled();
  });

  it('does not warn while the mood store is writable', () => {
    const plugin = makePlugin();
    plugin.moodStore = { readOnly: false };

    expect(plugin._warnIfMoodStoreReadOnly()).toBe(false);
    expect(noticeMessages).toEqual([]);
  });
});

/* ------------------------------------------------------------------------ *
 * J-08: the On This Day panel must not outlive the plugin
 * ------------------------------------------------------------------------ */

describe('On This Day teardown (J-08)', () => {
  it('closes an open On This Day panel when the plugin unloads', async () => {
    const closeOnThisDayModal = vi.fn();
    const plugin = makePlugin({
      './on-this-day': { OnThisDayProvider: class {}, OnThisDayModal: class {}, closeOnThisDayModal },
    });
    plugin._overlayRegistry = { clear: vi.fn() };
    plugin._overlayOriginalPositions = new Map();
    plugin._hostPositionMarkers = new Set();
    plugin._journalWriteQueue = { flush: vi.fn(async () => undefined) };
    plugin.viewVisibilityController = { unload: vi.fn(async () => undefined) };
    plugin.moodStore = { flush: vi.fn(async () => undefined) };
    plugin._flushWeatherCache = vi.fn(async () => undefined);
    plugin._flushGeocoderCache = vi.fn(async () => undefined);
    plugin._removeAllOverlays = vi.fn();
    plugin._endExifHover = vi.fn();
    plugin._removeExifDismissHandlers = vi.fn();
    plugin._unbindCapabilityRefresh = vi.fn();
    plugin.mediaService = { dispose: vi.fn() };

    const close = vi.fn();
    plugin.journalModal = { close };
    let ready;
    plugin.ensureJournalIndexReady = () => new Promise(resolve => { ready = resolve; });
    plugin.journalIndex = { getEntries: vi.fn() };
    const opening = plugin.openRandomMemory();
    await plugin.onunload();
    ready();
    await opening;

    expect(close).toHaveBeenCalledOnce();
    expect(plugin.journalModal).toBeNull();
    expect(plugin.journalIndex.getEntries).not.toHaveBeenCalled();
    expect(closeOnThisDayModal).toHaveBeenCalledTimes(1);
  });
});

/* ------------------------------------------------------------------------ *
 * U-11: capabilities must follow the live viewport
 * ------------------------------------------------------------------------ */

describe('live capability re-detection (U-11)', () => {
  it('re-detects capabilities and re-syncs the quick entry on resize and css-change', () => {
    const next = { isMobile: true, isMobileApp: true, isPhone: false, isPhoneLayout: true };
    const detectPlatformCapabilities = vi.fn(() => next);
    const plugin = makePlugin({
      './platform-capabilities': { detectPlatformCapabilities, usesPhoneLayout: () => true, resolveCapabilityRoute: () => 'full' },
    });
    plugin.capabilities = { isMobile: true, isMobileApp: true, isPhoneLayout: false };
    plugin._applyCapabilityClasses = vi.fn();
    plugin._mobileQuickEntry = { sync: vi.fn() };

    const listeners: Record<string, () => void> = {};
    const addEventListener = vi.spyOn(window, 'addEventListener').mockImplementation((type: string, listener: any) => {
      listeners[type] = listener;
    });

    plugin._bindCapabilityRefresh();
    expect(addEventListener).toHaveBeenCalledWith('resize', expect.any(Function));
    expect(addEventListener).toHaveBeenCalledWith('css-change', expect.any(Function));

    listeners.resize();

    expect(detectPlatformCapabilities).toHaveBeenCalled();
    expect(plugin.capabilities.isPhoneLayout).toBe(true);
    expect(plugin._applyCapabilityClasses).toHaveBeenCalled();
    expect(plugin._mobileQuickEntry.sync).toHaveBeenCalled();
  });
});

describe('mobile shared HEIC arrival', () => {
  it.each(['normal', 'editing', 'edit during refresh', 'pending request'])('refreshes the preferred cover once (%s)', async scenario => {
    vi.useFakeTimers();
    const plugin = makePlugin({
      './dayline-mobile': daylineMobile,
      './journal-timeline-view': { JOURNAL_TIMELINE_VIEW },
    }, { heicThumbCachePath: '.dayline/thumbs', displayLanguage: 'en' });
    plugin.capabilities = { isMobile: true, isPhoneLayout: false, routes: { heic: 'disabled' } };
    const path = 'Daily/2026-08-05.md';
    const entry = {
      path, date: '2026-08-05', title: 'Morning', cover: 'cover.heic',
      attachments: ['fallback.jpg'], media: [mediaLinks.createMediaAttachment('fallback.jpg', path)], tags: [],
    };
    plugin.journalIndex = { isReady: true, getEntries: () => [entry], filter: () => [entry], getEntry: () => entry };
    const store = plugin.heicThumbStore = {
      enabled: true, read: vi.fn(async () => null), invalidateIndex: vi.fn(),
    };
    plugin.app.metadataCache = { getFirstLinkpathDest: link => new HarnessTFile(link) };
    plugin.app.vault = { getResourcePath: file => 'resource://' + file.path };
    const service = plugin.mediaService = new MediaService(plugin.app, undefined, {
      capabilities: plugin.capabilities, heicThumbStore: store,
    });
    const invalidate = vi.spyOn(service, 'invalidate');
    let finishOldRead;
    if (scenario === 'pending request') {
      store.read.mockImplementationOnce(() => new Promise(resolve => { finishOldRead = resolve; }));
    }
    const calendar = { render: vi.fn(), _onMediaChanged: vi.fn() };
    const view = new JournalTimelineView({}, plugin);
    plugin.app.workspace.getLeavesOfType = type => type === JOURNAL_TIMELINE_VIEW
      ? [{ view }] : type === 'calendar-sidebar-view' ? [{ view: calendar }] : [];
    try {
      view.render();
      await vi.advanceTimersByTimeAsync(0);
      const image = () => view.contentEl.querySelector('article img');
      const fallback = image();
      if (scenario === 'pending request') {
        expect(finishOldRead).toBeTypeOf('function');
        expect(fallback.hasAttribute('src')).toBe(false);
      } else {
        expect(fallback.getAttribute('src')).toBe('resource://fallback.jpg');
        fallback.dispatchEvent(new Event('load'));
      }
      const edit = () => {
        view.contentEl.querySelector('article h3').click();
        const input = view.contentEl.querySelector('article input');
        input.value = 'Draft';
        return input;
      };
      let input = scenario === 'editing' || scenario === 'pending request' ? edit() : null;
      const paint = vi.spyOn(view, 'render');
      store.read.mockResolvedValue({ url: 'resource://preferred.jpg' });
      const file = new HarnessTFile('.dayline/thumbs/cover.jpg');
      plugin._notifyCalendarImageChange(file);
      plugin._handleHeicThumbCacheChange(file);
      plugin._handleHeicThumbCacheChange(new HarnessTFile('.dayline/thumbs/index.json'));
      await vi.advanceTimersByTimeAsync(3000);
      if (scenario === 'edit during refresh') input = edit();
      if (scenario === 'pending request') {
        finishOldRead(null);
        await vi.advanceTimersByTimeAsync(0);
        expect(fallback.hasAttribute('src')).toBe(false);
        view.scheduleRender();
      }
      await vi.advanceTimersByTimeAsync(500);
      expect(store.invalidateIndex).toHaveBeenCalledOnce();
      expect(invalidate).toHaveBeenCalledOnce();
      expect(calendar.render).toHaveBeenCalledOnce();
      expect(calendar._onMediaChanged).not.toHaveBeenCalled();
      expect(paint).toHaveBeenCalledOnce();
      const preferred = await service.loadFirstCover(entry.media, mediaLinks.createMediaAttachment(entry.cover, path));
      expect(preferred.url).toBe('resource://preferred.jpg');
      expect(image().getAttribute('src')).toBe(preferred.url);
      fallback.dispatchEvent(new Event('error'));
      expect(image().getAttribute('src')).toBe(preferred.url);
      if (input) {
        expect(document.activeElement).toBe(input);
        expect(input.value).toBe('Draft');
      }
    } finally {
      view.onClose();
      view.contentEl.remove();
      service.dispose();
    }
  });
});

describe('HEIC sync overlapping a stale adapter read', () => {
  it.each(['normal', 'editing', 'filtered failed draft'].flatMap(mode =>
    [50, 150].map(delay => ({ mode, delay }))))('recovers on a later paint ($mode, old read at +$delay ms)', exerciseSync);

  it.each(['editing', 'filtered failed draft'].flatMap(mode =>
    ['before lookup', 'during readBinary'].map(change => ({ mode, change }))))(
    'honors a reindexed cover ($mode, $change)', exerciseSync);

  async function exerciseSync({ mode, delay = 150, change }) {
    vi.useFakeTimers();
    const dir = '.dayline/thumbs';
    const indexPath = dir + '/index.json';
    const thumbPath = dir + '/preferred.jpg';
    const plugin = makePlugin({
      './dayline-mobile': daylineMobile,
      './journal-timeline-view': { JOURNAL_TIMELINE_VIEW },
    }, { heicThumbCachePath: dir, displayLanguage: 'en' });
    plugin.capabilities = { isMobile: true, isPhoneLayout: false, routes: { heic: 'disabled' } };
    const path = 'Daily/2026-08-05.md';
    const note = new HarnessTFile(path);
    const frontmatter = { title: 'Morning', cover: 'cover.heic' };
    plugin.saveJournalTitle = vi.fn().mockRejectedValue(new Error('disk full'));
    const files = new Map([frontmatter.cover, 'fallback.jpg'].map(name =>
      [name, Object.assign(new HarnessTFile(name), { stat: { size: 42, mtime: 1 } })]));
    let index = JSON.stringify({ version: 1, entries: {} });
    let release, releaseBinary;
    const adapter = {
      exists: async name => name === indexPath || name === thumbPath,
      read: vi.fn(async name => {
        if (name !== indexPath) throw Error(name);
        const snapshot = index;
        if (!release) await new Promise(resolve => { release = resolve; });
        return snapshot;
      }),
      readBinary: vi.fn(async name => {
        if (name !== thumbPath) throw Error(name);
        if (change === 'during readBinary') await new Promise(resolve => { releaseBinary = resolve; });
        return new Uint8Array([255, 216, 255, 217]).buffer;
      }),
      writeBinary: vi.fn(),
    };
    plugin.app.metadataCache = {
      getFirstLinkpathDest: name => files.get(name),
      getFileCache: () => ({ frontmatter, embeds: [{ link: 'fallback.jpg' }] }),
    };
    plugin.app.vault = {
      adapter, getResourcePath: file => 'resource://' + file.path,
      getMarkdownFiles: () => [note], getAbstractFileByPath: name => name === path ? note : files.get(name),
      cachedRead: async () => '![[fallback.jpg]]',
    };
    const journal = plugin.journalIndex = new JournalIndex(plugin.app);
    await journal.refresh(plugin.settings);
    const entry = journal.getEntry(path);
    expect(entry.cover).toBe('cover.heic');
    plugin.ensureJournalIndexReady = async () => {};
    const store = plugin.heicThumbStore = new heicThumbStore.HeicThumbStore(plugin.app, {
      getDir: () => dir, allowWrites: () => false,
    });
    const preview = new PreviewCache(plugin.app, store, { allowGenerate: () => false });
    const service = plugin.mediaService = new MediaService(plugin.app, undefined, {
      capabilities: plugin.capabilities, heicThumbStore: store, previewCache: preview,
    });
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL() { return 'blob:preferred'; }
      static revokeObjectURL() {}
    });
    let view;
    try {
      plugin._handleHeicThumbCacheChange(new HarnessTFile(thumbPath));
      await vi.advanceTimersByTimeAsync(2900);
      view = new JournalTimelineView({}, plugin);
      plugin.app.workspace.getLeavesOfType = type => type === JOURNAL_TIMELINE_VIEW ? [{ view }] : [];
      await view.onOpen();
      await vi.advanceTimersByTimeAsync(0);
      expect(adapter.read.mock.calls).toEqual([[indexPath]]);
      let card = view.contentEl.querySelector('article');
      const image = () => view.contentEl.querySelector('article img');
      let input, error, retry;
      const edit = async () => {
        card = view.contentEl.querySelector('article');
        card.querySelector('h3').click();
        input = card.querySelector('input');
        input.value = 'Unpublished';
        if (mode === 'filtered failed draft') {
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          await vi.advanceTimersByTimeAsync(0);
          error = card.querySelector('[role=alert]');
          retry = card.querySelector('button');
          expect(error.textContent).toContain('disk full');
          view.filter.query = 'excluded';
          view.render();
          expect(view.contentEl.querySelector('.journal-timeline-pending-edit article')).toBe(card);
        }
        input.setSelectionRange(2, 6, 'backward');
      };
      if (!change && mode !== 'normal') await edit();
      index = JSON.stringify({ version: 1, entries: {
        [heicThumbStore.sourceKey(entry.cover)]: {
          path: entry.cover, size: 42, mtime: 1, file: 'preferred.jpg', bytes: 4, createdAt: 1, width: 1, height: 1,
        },
      } });
      plugin._handleHeicThumbCacheChange(new HarnessTFile(indexPath));
      await vi.advanceTimersByTimeAsync(100 + delay);
      release();
      await vi.advanceTimersByTimeAsync(200);
      const fallback = image();
      expect(fallback.getAttribute('src')).toBe('resource://fallback.jpg');
      fallback.dispatchEvent(new Event('load'));
      if (change) await edit();
      const paint = vi.spyOn(view, 'render');
      await vi.advanceTimersByTimeAsync(61000);
      expect(paint).not.toHaveBeenCalled();
      expect(adapter.read).toHaveBeenCalledTimes(1);
      expect(adapter.readBinary).not.toHaveBeenCalled();
      const lookup = vi.spyOn(service, 'loadFirstCover');
      if (change === 'during readBinary' || !change) {
        view.render();
        await vi.advanceTimersByTimeAsync(0);
        expect(adapter.read.mock.calls).toEqual([[indexPath], [indexPath]]);
        expect(adapter.readBinary.mock.calls).toEqual([[thumbPath]]);
      }
      if (change) {
        paint.mockClear();
        frontmatter.cover = 'fallback.jpg';
        await journal.refreshFile(path, plugin.settings);
        expect(journal.getEntry(path).cover).toBe('fallback.jpg');
        if (change === 'during readBinary') {
          releaseBinary();
          // Settle the old lookup before the subscription's scheduled paint.
          expect((await lookup.mock.results[0].value).url).toBe('blob:preferred');
          expect(paint).not.toHaveBeenCalled();
          expect(image().getAttribute('src')).toBe('resource://fallback.jpg');
        }
        await vi.advanceTimersByTimeAsync(0);
        expect(paint).toHaveBeenCalledOnce();
      }
      const expected = change ? 'resource://fallback.jpg' : 'blob:preferred';
      expect(image().getAttribute('src')).toBe(expected);
      if (change === 'before lookup') expect(adapter.readBinary).not.toHaveBeenCalled();
      expect(adapter.writeBinary).not.toHaveBeenCalled();
      fallback.dispatchEvent(new Event('error'));
      expect(image().getAttribute('src')).toBe(expected);
      if (input) {
        expect(document.activeElement).toBe(input);
        expect([input.value, input.selectionStart, input.selectionEnd, input.selectionDirection])
          .toEqual(['Unpublished', 2, 6, 'backward']);
        expect(view.contentEl.querySelector('article')).toBe(card);
      }
      if (retry) {
        expect(card.querySelector('[role=alert]')).toBe(error);
        expect(card.querySelector('button')).toBe(retry);
        retry.click();
        await vi.advanceTimersByTimeAsync(0);
        expect(plugin.saveJournalTitle).toHaveBeenCalledTimes(2);
      }
    } finally {
      release?.();
      releaseBinary?.();
      view?.onClose();
      view?.contentEl.remove();
      service.dispose();
      preview.dispose();
      store.dispose();
      vi.unstubAllGlobals();
    }
  }
});

describe('journal frontmatter actions', () => {
  async function host(frontmatter, path = 'Daily/2026-09-07.md', link = 'lake.jpg') {
    const file = new HarnessTFile(path);
    file.stat = { mtime: 1 };
    const photo = new HarnessTFile('Media/lake.jpg');
    photo.stat = { ctime: 10, mtime: 11 };
    const state = { file, photo, body: '![[lake.jpg|200]]', embeds: [{ link: 'lake.jpg', original: '![[lake.jpg|200]]' }] };
    const plugin = makePlugin({
      './journal-index': journalIndexModule,
      './journal-timeline-filters': timelineFilters,
      obsidian: { ...obsidianStub, requireApiVersion: () => !state.legacy, getFrontMatterInfo: text => ({ exists: true, frontmatter: text.split('\n')[1], contentStart: text.indexOf('\n---\n') + 5 }), parseYaml: JSON.parse },
    }, { displayLanguage: 'en' });
    const read = async () => '---\n' + JSON.stringify(frontmatter) + '\n---\n' + state.body;
    plugin.app.vault = { getAbstractFileByPath: key => key === path ? state.file : key === state.photo?.path ? state.photo : null, read, cachedRead: read };
    plugin.app.metadataCache = { getFileCache: () => ({ frontmatter, embeds: state.embeds }), getFirstLinkpathDest: target => target === mediaLinks.normalizeMediaLink(link) ? state.photo : null };
    plugin.app.fileManager = { processFrontMatter: vi.fn(async (_file, update) => update(frontmatter)) };
    plugin.journalIndex = new JournalIndex(plugin.app);
    await plugin.journalIndex.refreshFile(path, plugin.settings);
    vi.spyOn(plugin.journalIndex, 'refreshFile');
    return { plugin, path, state, origin: plugin.journalIndex.getEntry(path) };
  }

  function showPhotos(plugin, origin, index = 0, photos = collectJournalPhotos(origin)) {
    plugin.mediaService = { loadCover: async () => null, loadFullImage: async () => null, getMetadata: async () => null };
    const modal = new MediaLightboxModal(plugin.app, plugin, photos, index);
    modal.onOpen();
    return {
      modal,
      click(action) {
        const buttons = modal.contentEl.querySelectorAll('.dayline-modal-actions button');
        const button = buttons[action === 'favorite' ? 1 : 0];
        expect(button.disabled).toBe(false);
        button.click();
        return button;
      },
      move(direction) {
        modal.contentEl.querySelectorAll('.dayline-lightbox-nav button')[direction === 'next' ? 1 : 0].click();
      },
    };
  }

  async function forestNote(source = 'cover') {
    const fm = { cover: '[[forest.jpg]]', title: 'Keep' };
    const { plugin, state, path } = await host(fm, undefined, 'forest.jpg');
    state.photo.path = 'Media/forest.jpg';
    state.body = source === 'embed' ? '![[forest.jpg]]' : '';
    state.embeds = state.body ? [{ link: 'forest.jpg', original: state.body }] : [];
    if (source === 'photos') fm.photos = ['forest.jpg'];
    await plugin.journalIndex.refreshFile(path, plugin.settings);
    const origin = plugin.journalIndex.getEntry(path);
    const photos = buildGalleryModel([origin]).flatPhotos;
    expect(photos).toHaveLength(1);
    expect(photos[0].isCover).toBe(true);
    return { fm, plugin, state, path, origin, photos };
  }

  it.each(['gallery', 'timeline'])('toggles a standalone cover twice from the %s photo collection', async source => {
    const { fm, plugin, origin, photos } = await forestNote();
    const viewer = showPhotos(plugin, origin, 0, source === 'gallery' ? photos : collectJournalPhotos(origin));
    for (const enabled of [true, false]) {
      plugin.app.fileManager.processFrontMatter.mockClear();
      const star = viewer.click('favorite');
      await flush();
      await flush();
      expect(plugin.app.fileManager.processFrontMatter).toHaveBeenCalledOnce();
      expect(fm).toEqual({ title: 'Keep', cover: '[[forest.jpg]]', ...(enabled ? { favorite: true } : {}) });
      expect(star.getAttribute('aria-pressed')).toBe(String(enabled));
    }
    expect(noticeMessages).toEqual([]);
    viewer.modal.onClose();
  });

  it.each(['embed', 'photos', 'replace cover', 'remove cover', 'replace file', 'replace journal', 'change during read'])(
    'does not authorize a stale favorite using a cover after %s', async reason => {
      const { fm, plugin, state, path, origin, photos } = await forestNote(reason);
      const viewer = showPhotos(plugin, origin, 0, photos);
      if (reason === 'embed') { state.body = ''; state.embeds = []; }
      if (reason === 'photos') delete fm.photos;
      if (reason === 'replace cover') fm.cover = '[[other.jpg]]';
      if (reason === 'remove cover') delete fm.cover;
      if (reason === 'replace file') state.photo = Object.assign(new HarnessTFile(state.photo.path), { stat: { ...state.photo.stat } });
      if (reason === 'replace journal') state.file = Object.assign(new HarnessTFile(path), { stat: { ...state.file.stat } });
      if (reason === 'change during read') {
        const first = await plugin.app.vault.read();
        vi.spyOn(plugin.app.vault, 'read').mockResolvedValueOnce(first).mockResolvedValueOnce(first.replace('forest.jpg', 'new.jpg'));
      }
      if (reason === 'embed' || reason === 'photos') await plugin.journalIndex.refreshFile(path, plugin.settings);
      const before = structuredClone(fm);
      viewer.click('favorite');
      await flush();
      await flush();
      expect(plugin.app.fileManager.processFrontMatter).not.toHaveBeenCalled();
      expect(fm).toEqual(before);
      expect(noticeMessages.at(-1)).toMatch(/refresh/i);
      viewer.modal.onClose();
    });

  const coast = '![[coast.jpg|240]]';
  async function coastNote(body, positioned = true, source = 'timeline') {
    const fm = { favorite: false, title: 'Keep' };
    const { plugin, state, path } = await host(fm, undefined, 'coast.jpg');
    state.photo.path = 'Media/coast.jpg';
    state.body = body;
    const content = await plugin.app.vault.read();
    const offset = content.indexOf(coast);
    const position = positioned ? { start: { offset } } : undefined;
    state.embeds = [{ link: 'coast.jpg', original: coast, position }];
    await plugin.journalIndex.refreshFile(path, plugin.settings);
    const origin = plugin.journalIndex.getEntry(path);
    const photos = source === 'gallery' ? buildGalleryModel([origin]).flatPhotos : collectJournalPhotos(origin);
    return { plugin, state, fm, content, offset, viewer: showPhotos(plugin, origin, 0, photos) };
  }

  describe.each(['favorite', 'cover'])('container Markdown %s', action => {
    describe.each([true, false])('legacy metadata API = %s', legacy => {
      it.each(['gallery', 'timeline'])('accepts an indented child list in the %s collection', async source => {
        const { plugin, state, fm, viewer } = await coastNote('- list\n    - ' + coast, true, source);
        state.legacy = legacy;
        viewer.click(action);
        await flush();
        await flush();
        expect(plugin.app.fileManager.processFrontMatter).toHaveBeenCalledOnce();
        expect(fm).toEqual({ title: 'Keep', favorite: action === 'favorite', ...(action === 'cover' ? { cover: '[[coast.jpg]]' } : {}) });
        expect(noticeMessages).toEqual([]);
        viewer.modal.onClose();
      });
    });

    it.each(['> - item\n>   ' + coast, '- item\n\n  ' + coast])('accepts a live list image in %s', async body => {
      const { plugin, fm, viewer } = await coastNote(body);
      viewer.click(action);
      await flush();
      await flush();
      expect(plugin.app.fileManager.processFrontMatter).toHaveBeenCalledOnce();
      expect(fm).toEqual({ title: 'Keep', favorite: action === 'favorite', ...(action === 'cover' ? { cover: '[[coast.jpg]]' } : {}) });
      expect(noticeMessages).toEqual([]);
      viewer.modal.onClose();
    });

    describe.each(['before click', 'second read'])('stale cache at %s', timing => {
      it.each([
        ['list tilde fence', '- item\n\n    ~~~\n  ' + coast + '\n    ~~~'],
        ['list backtick fence', '- item\n\n    ```\n  ' + coast + '\n    ```'],
        ['list HTML comment', '- item\n\n    <!--\n  ' + coast + '\n    -->'],
        ['quote in list', '- > ~~~\n  > ' + coast + '\n  > ~~~'],
        ['new paragraph', 'Price `100\n\n`' + coast + '`'],
      ])('rejects %s at the original offset', async (_label, replacement) => {
        const body = 'x'.repeat(replacement.indexOf(coast)) + coast;
        const { plugin, state, fm, viewer, content, offset } = await coastNote(body);
        const before = structuredClone(fm);
        const stale = content.replace(body, replacement);
        expect(stale.indexOf(coast)).toBe(offset);
        const read = vi.spyOn(plugin.app.vault, 'read');
        if (timing === 'second read') read.mockResolvedValueOnce(content);
        read.mockResolvedValue(stale);
        viewer.click(action);
        await flush();
        await flush();
        expect.soft(plugin.app.fileManager.processFrontMatter).not.toHaveBeenCalled();
        expect.soft(fm).toEqual(before);
        expect.soft(noticeMessages.at(-1)).toMatch(/refresh/i);
        expect(read).toHaveBeenCalledTimes(timing === 'before click' ? 1 : 2);
        expect(state.file.stat.mtime).toBe(1);
        expect(state.embeds[0].position.start.offset).toBe(offset);
        viewer.modal.onClose();
      });
    });
  });

  describe.each(['favorite', 'cover'])('live Markdown for %s', action => {
    it.each(['before click', 'second read'])('rejects a cached same-offset tilde-fenced image at %s', async timing => {
      const { plugin, state, fm, content, offset, viewer } = await coastNote('abc\n' + coast + '\nxyz');
      const before = structuredClone(fm);
      const fenced = content.replace('abc', '~~~').replace('xyz', '~~~');
      expect(fenced.indexOf(coast)).toBe(offset);
      const read = vi.spyOn(plugin.app.vault, 'read');
      if (timing === 'second read') read.mockResolvedValueOnce(content);
      read.mockResolvedValue(fenced);
      viewer.click(action);
      await flush();
      await flush();
      expect.soft(plugin.app.fileManager.processFrontMatter).not.toHaveBeenCalled();
      expect.soft(fm).toEqual(before);
      expect(state.file.stat.mtime).toBe(1);
      expect(state.embeds[0].position.start.offset).toBe(offset);
      expect(read).toHaveBeenCalledTimes(timing === 'before click' ? 1 : 2);
      expect(noticeMessages.at(-1)).toMatch(/refresh/i);
      viewer.modal.onClose();
    });

    it.each([
      ['backtick fence', '```md\n', '\n```'],
      ['long fence with short inner fence', '~~~~\n~~~\n', '\n~~~~'],
      ['quoted delimiter within a fence', '~~~\n> ~~~\n', '\n~~~'],
      ['indent', '    ', ''],
      ['tab', '\t', ''],
      ['inline code', 'word `', '`'],
      ['multi-backtick span', '``foo ` ', '``'],
      ['Obsidian comment', '%%\n', '\n%%'],
      ['HTML comment', '<!-- ', ' -->'],
      ['escaped image', '\\', ''],
      ['missing position inside comment', '<!--\n', '\n-->'],
    ])('rejects stale metadata inside %s', async (reason, prefix, suffix) => {
      const { plugin, state, fm, viewer } = await coastNote('x'.repeat(prefix.length) + coast, !reason.startsWith('missing'));
      const before = { ...fm };
      state.body = prefix + coast + suffix;
      viewer.click(action);
      await flush();
      await flush();
      expect.soft(plugin.app.fileManager.processFrontMatter).not.toHaveBeenCalled();
      expect.soft(fm).toEqual(before);
      expect(noticeMessages.at(-1)).toMatch(/refresh/i);
      viewer.modal.onClose();
    });

    it('requires a live image at one of the cached offsets even with duplicate text', async () => {
      const { plugin, state, content, offset, fm, viewer } = await coastNote('abc\n' + coast + '\nxyz\n' + coast);
      state.body = '~~~\n' + coast + '\n~~~\n' + coast;
      const before = { ...fm };
      viewer.click(action);
      await flush();
      await flush();
      expect(plugin.app.fileManager.processFrontMatter).not.toHaveBeenCalled();
      expect(fm).toEqual(before);
      expect(noticeMessages.at(-1)).toMatch(/refresh/i);
      const second = content.lastIndexOf(coast);
      expect(second).toBeGreaterThan(offset);
      state.embeds.push({ link: 'coast.jpg', original: coast, position: { start: { offset: second } } });
      viewer.click(action);
      await flush();
      await flush();
      expect(plugin.app.fileManager.processFrontMatter).toHaveBeenCalledOnce();
      viewer.modal.onClose();
    });

    it('accepts a real image after longer closing fences and comments with CRLF', async () => {
      const { plugin, fm, viewer } = await coastNote('~~~md\r\n<!-- ` %%\r\n~~~~\r\n%% text %%\r\n' + coast);
      viewer.click(action);
      await flush();
      await flush();
      expect(plugin.app.fileManager.processFrontMatter).toHaveBeenCalledOnce();
      expect(fm).toEqual({ title: 'Keep', favorite: action === 'favorite', ...(action === 'cover' ? { cover: '[[coast.jpg]]' } : {}) });
      expect(noticeMessages).toEqual([]);
      viewer.modal.onClose();
    });
  });

  describe.each(['favorite', 'cover'])('Lightbox %s', action => {
    it.each(['removed', 'deleted', 'renamed in place', 'different folder', 'recreated', 'same timestamps', 'ctime changed', 'revisited'])(
      'refuses a stale displayed target after %s', async reason => {
        const fm = { favorite: false, cover: 'old.jpg', title: 'Keep' };
        const before = { ...fm };
        const { plugin, state, origin } = await host(fm);
        const viewer = showPhotos(plugin, origin);
        if (reason === 'revisited') viewer.move('next');
        const original = state.photo;
        if (reason === 'removed') state.body = '';
        if (reason === 'deleted') state.photo = null;
        if (reason === 'renamed in place') original.path = 'Media/new.jpg';
        if (reason === 'ctime changed') original.stat.ctime++;
        if (['different folder', 'recreated', 'same timestamps', 'revisited'].includes(reason)) {
          state.photo = new HarnessTFile(reason === 'different folder' ? 'Another/lake.jpg' : original.path);
          state.photo.stat = { ...original.stat, ctime: reason === 'recreated' ? 99 : original.stat.ctime };
        }
        if (reason === 'different folder') {
          const lookup = plugin.app.vault.getAbstractFileByPath;
          plugin.app.vault.getAbstractFileByPath = key => key === original.path ? original : lookup(key);
        }
        if (reason === 'revisited') viewer.move('previous');
        const button = viewer.click(action);
        await flush();
        await flush();
        expect.soft(plugin.app.fileManager.processFrontMatter).not.toHaveBeenCalled();
        expect.soft(fm).toEqual(before);
        expect(button.disabled).toBe(false);
        expect(noticeMessages.at(-1)).toMatch(/refresh/i);
        viewer.modal.onClose();
      });

    it.each(['body', 'frontmatter', 'rename', 'delete', 'replace', 'replace journal', 'leave index'])(
      'rechecks %s after preflight with unchanged mtime and stale metadata', async reason => {
        const fm = { favorite: false, title: 'Keep', ...(reason === 'frontmatter' ? { photos: ['[[lake.jpg]]'] } : {}) };
        const before = structuredClone(fm);
        const { plugin, path, state, origin } = await host(fm);
        if (reason === 'frontmatter') { state.body = ''; state.embeds = []; }
        const viewer = showPhotos(plugin, origin);
        const vault = plugin.app.vault;
        const read = vault.read;
        const first = await read();
        const second = vi.spyOn(vault, 'read').mockResolvedValueOnce(first).mockImplementationOnce(async () => {
          if (reason === 'body') return first.replace('![[lake.jpg|200]]', '');
          if (reason === 'frontmatter') return first.replace('[[lake.jpg]]', '[[other.jpg]]');
          if (reason === 'rename') state.photo.path = 'Media/renamed.jpg';
          if (reason === 'delete') state.photo = null;
          if (reason === 'replace') state.photo = Object.assign(new HarnessTFile(state.photo.path), { stat: { ...state.photo.stat } });
          if (reason === 'replace journal') state.file = Object.assign(new HarnessTFile(path), { stat: { ...state.file.stat } });
          if (reason === 'leave index') plugin.journalIndex.removeFile(path);
          return first;
        });
        const button = viewer.click(action);
        await flush();
        await flush();
        expect.soft(plugin.app.fileManager.processFrontMatter).not.toHaveBeenCalled();
        expect.soft(fm).toEqual(before);
        expect.soft(second).toHaveBeenCalledTimes(2);
        expect(button.disabled).toBe(false);
        expect(noticeMessages.at(-1)).toMatch(/refresh/i);
        viewer.modal.onClose();
      });

    it('accepts a current embedded wikilink after returning to its slide', async () => {
      const fm = { favorite: false, cover: 'old.jpg' };
      const { plugin, origin } = await host(fm);
      const viewer = showPhotos(plugin, origin);
      viewer.move('next');
      viewer.move('previous');
      viewer.click(action);
      await flush();
      await flush();
      expect(plugin.app.fileManager.processFrontMatter).toHaveBeenCalledOnce();
      expect(fm).toEqual({ favorite: action === 'favorite', cover: action === 'cover' ? '[[lake.jpg]]' : 'old.jpg' });
      expect(noticeMessages).toEqual([]);
      viewer.modal.onClose();
    });

    it.each(['[[../Media/lake.jpg|300]]', 'https://host.test/p.jpg?q=a%20b'])(
      'uses the newly displayed frontmatter image %s even if the previous image disappears', async link => {
        const fm = { favorite: false, media: [link] };
        const { plugin, state, origin } = await host(fm, undefined, link);
        const viewer = showPhotos(plugin, origin);
        viewer.move('next');
        state.body = '';
        state.embeds = [];
        viewer.click(action);
        await flush();
        await flush();
        expect(plugin.app.fileManager.processFrontMatter).toHaveBeenCalledOnce();
        expect(fm).toEqual({ media: [link], favorite: action === 'favorite',
          ...(action === 'cover' ? { cover: link.replace('|300', '') } : {}) });
        expect(noticeMessages).toEqual([]);
        viewer.modal.onClose();
      });
  });

  it('does not require a photo for the ordinary journal star', async () => {
    const fm = { title: 'Keep' };
    const { plugin, path, origin, state } = await host(fm);
    state.photo = null;
    state.body = '';
    await expect(plugin.toggleJournalFavorite(path, origin)).resolves.toBe(true);
    expect(fm).toEqual({ title: 'Keep', favorite: true });
  });

  it.each([true, false])('writes a current embedded image on both metadata APIs (legacy=%s)', async legacy => {
    const fm = { title: 'Keep' };
    const { plugin, path, state, origin } = await host(fm);
    state.legacy = legacy;
    await plugin.setJournalCover(path, origin.media[0].link, origin);
    expect(fm).toEqual({ title: 'Keep', cover: '[[lake.jpg]]' });
    expect(plugin.app.fileManager.processFrontMatter).toHaveBeenCalledOnce();
    expect(plugin.journalIndex.getEntry(path).cover).toBe('[[lake.jpg]]');
  });

  it.each(['removed', 'source', 'date', 'replaced', 'reindexed', 'during read', 'modified during read'])('rejects both stale actions before processFrontMatter: %s', async reason => {
    for (const cover of [true, false]) {
      const fm = { favorite: true, cover: 'old.jpg', recorded: 'bad date' };
      const before = { ...fm };
      const { plugin, path, state, origin } = await host(fm);
      expect(origin).toBeDefined();
      if (reason === 'removed') plugin.journalIndex.removeFile(path);
      if (reason === 'source') plugin.settings.dailyFolder = 'Elsewhere';
      if (reason === 'date') plugin.settings.journalSources = [{ type: 'daily', path: 'Daily', id: 'daily', dateField: 'recorded' }];
      if (reason === 'replaced' || reason === 'reindexed') state.file = new HarnessTFile(path);
      if (reason === 'reindexed') await plugin.journalIndex.refreshFile(path, plugin.settings);
      const action = cover ? plugin.setJournalCover(path, '[[lake.jpg|200]]', origin) : plugin.toggleJournalFavorite(path, origin);
      if (reason === 'during read') state.file = new HarnessTFile(path);
      if (reason === 'modified during read') state.file.stat.mtime++;
      await expect(action).rejects.toThrow();
      expect(plugin.app.fileManager.processFrontMatter).not.toHaveBeenCalled();
      expect(fm).toEqual(before);
    }
  });

  it.each(['renamed', 'deleted', 'removed', 'cover only', 'replaced note'])('protects the original note from an old lightbox after %s', async reason => {
    const fm = { favorite: false, cover: 'old.jpg' };
    const { plugin, path, state, origin } = await host(fm);
    plugin.mediaService = { loadCover: async () => null, loadFullImage: async () => null, getMetadata: async () => null };
    const modal = new MediaLightboxModal(plugin.app, plugin, collectJournalPhotos(origin));
    modal.onOpen();
    const [cover, favorite] = modal.contentEl.querySelectorAll('.dayline-modal-actions button');
    if (reason === 'deleted') state.photo = null;
    if (reason === 'renamed') {
      state.body = '![[renamed.jpg]]';
      state.embeds = [{ link: 'renamed.jpg', original: state.body }];
      state.photo.path = 'Media/renamed.jpg';
    }
    if (reason === 'removed' || reason === 'cover only') state.body = '';
    if (reason === 'cover only') { fm.cover = 'lake.jpg'; state.embeds = []; }
    if (reason === 'replaced note') state.file = new HarnessTFile(path);
    if (reason !== 'removed') await plugin.journalIndex.refreshFile(path, plugin.settings);
    const before = { ...fm };
    (reason === 'replaced note' ? favorite : cover).click();
    await flush();
    await flush();
    expect(plugin.app.fileManager.processFrontMatter).not.toHaveBeenCalled();
    expect(fm).toEqual(before);
    expect(noticeMessages.at(-1)).toMatch(/refresh/i);
    modal.onClose();
  });

  it.each(['Favorite', 'STARRED', 'Pinned'])('reads any enabled spelling of %s and removes only active aliases', async key => {
    const fm = { favorite: false, starred: 'no', pinned: 0, [key]: true };
    const { plugin, path, origin } = await host(fm);
    expect(origin.favorite).toBe(true);
    expect(await plugin.toggleJournalFavorite(path, origin)).toBe(false);
    expect(fm).toEqual({ starred: 'no', pinned: 0 });
    expect(plugin.journalIndex.getEntry(path).favorite).toBe(false);
    expect(await plugin.toggleJournalFavorite(path, origin)).toBe(true);
    expect(plugin.journalIndex.getEntry(path).favorite).toBe(true);
  });

  it('uses one slot for both modal types, ignoring delayed startup, old close callbacks and unload', async () => {
    const events = [];
    const instances = [];
    class Window {
      constructor(_app, _plugin, _items, _position, release) { this.release = release; instances.push(this); }
      open() { events.push('open ' + this.constructor.name); }
      close() { events.push('close ' + this.constructor.name); }
    }
    const plugin = makePlugin({
      './random-memory-modal': { RandomMemoryModal: class Memory extends Window {} },
      './media-lightbox-modal': { MediaLightboxModal: class Photo extends Window {} },
      './random-memory': { RandomMemoryDeck, collectRandomMemoryCandidates },
    });
    let ready;
    plugin.ensureJournalIndexReady = () => new Promise(resolve => { ready = resolve; });
    plugin.journalIndex = { getEntries: () => [] };
    const pending = plugin.openRandomMemory();
    plugin.openPhotoLightbox([{}]);
    ready();
    await pending;
    expect(events).toEqual(['open Photo']);
    const next = plugin.openRandomMemory();
    ready();
    await next;
    expect(events).toEqual(['open Photo', 'close Photo', 'open Memory']);
    instances[0].release();
    plugin.openPhotoLightbox([{}]);
    expect(events.slice(-2)).toEqual(['close Memory', 'open Photo']);
    instances[1].release();
    const last = plugin.openRandomMemory();
    plugin._unloading = true;
    ready();
    await last;
    plugin.openPhotoLightbox([{}]);
    expect(events).toHaveLength(5);
  });

  it('canonicalizes favorites and removes only enabled aliases, preserving other properties', async () => {
    const fm = { Favorite: false, starred: 'no', pinned: 0, title: 'Keep' };
    const { plugin, path, origin } = await host(fm);
    await expect(plugin.toggleJournalFavorite(path, origin)).resolves.toBe(true);
    expect(fm).toEqual({ favorite: true, starred: 'no', pinned: 0, title: 'Keep' });
    Object.assign(fm, { Starred: 'YES', pinned: 1 });
    await expect(plugin.toggleJournalFavorite(path, origin)).resolves.toBe(false);
    expect(fm).toEqual({ starred: 'no', title: 'Keep' });
    expect(plugin.journalIndex.refreshFile).toHaveBeenCalledTimes(2);
  });

  it.each([['[[a b.jpg|320x240]]', '[[a b.jpg]]'], ['![[../a%20b.png|320]]', '![[../a%20b.png]]'],
    ['../relative.jpg|300', '../relative.jpg'], ['[[note.jpg|sunset]]', '[[note.jpg|sunset]]'],
    ['https://host.test/photo.jpg?size=large|100', 'https://host.test/photo.jpg?size=large|100']])('preserves the link in %s', async (input, expected) => {
    const fm = { Cover: 'prior.jpg', starred: 'true', title: 'Keep', photos: [expected] };
    const { plugin, path, origin } = await host(fm, undefined, expected);
    await plugin.setJournalCover(path, input, origin);
    expect(fm).toEqual({ cover: expected, starred: 'true', title: 'Keep', photos: [expected] });
    expect(plugin.journalIndex.refreshFile).toHaveBeenCalledWith(path, plugin.settings);
    await expect(plugin.toggleJournalFavorite(path, origin)).resolves.toBe(false);
    expect(fm).not.toHaveProperty('starred');
  });

  it.each(['Daily-other/2026-09-07.md', 'Daily/cover.jpg'])('refuses out-of-scope actions on %s', async path => {
    const { plugin, origin } = await host({}, path);
    await expect(plugin.toggleJournalFavorite(path, origin)).rejects.toThrow();
    await expect(plugin.setJournalCover(path, 'a.jpg', origin)).rejects.toThrow();
    expect(plugin.app.fileManager.processFrontMatter).not.toHaveBeenCalled();
  });

  it.each([[false, true], [true, true], [true, false]])('reveals a new timeline pane once (modern=%s, available=%s)', async (modern, available) => {
    const requireApiVersion = vi.fn(() => modern);
    const plugin = makePlugin({ obsidian: { ...obsidianStub, requireApiVersion } });
    const events = [];
    const leaf = { setViewState: async () => { await Promise.resolve(); events.push('state'); } };
    const reveal = vi.fn(() => events.push('reveal'));
    const activate = vi.fn(() => events.push('activate'));
    plugin._usesPhoneDaylineMode = () => false;
    plugin.app = { workspace: { getRightLeaf: () => leaf, revealLeaf: available ? reveal : undefined, setActiveLeaf: activate } };
    await plugin._openTimelineView();
    expect(events).toEqual(['state', modern && available ? 'reveal' : 'activate']);
    expect(reveal.mock.calls).toEqual(modern && available ? [[leaf]] : []);
    expect(activate.mock.calls).toEqual(modern && available ? [] : [[leaf]]);
  });

  it('does not open a random memory if the plugin unloaded before the index became ready', async () => {
    const plugin = makePlugin();
    let ready;
    plugin.ensureJournalIndexReady = () => new Promise(resolve => { ready = resolve; });
    plugin.journalIndex = { getEntries: vi.fn(() => []) };
    const opening = plugin.openRandomMemory();
    plugin._unloading = true;
    ready();
    await opening;
    expect(plugin.journalIndex.getEntries).not.toHaveBeenCalled();
    expect(plugin.journalModal).toBeUndefined();
  });

  it('opens at most one memory modal while index startup is shared and releases it when closed', async () => {
    const open = vi.fn();
    class Memory { constructor(_app, _plugin, _deck, _today, release) { this.release = release; } open = open; }
    const plugin = makePlugin({
      './random-memory-modal': { RandomMemoryModal: Memory },
      './random-memory': { RandomMemoryDeck, collectRandomMemoryCandidates },
    });
    plugin.ensureJournalIndexReady = vi.fn();
    plugin.journalIndex = { getEntries: () => [] };
    await Promise.all([plugin.openRandomMemory(), plugin.openRandomMemory()]);
    expect(open).toHaveBeenCalledOnce();
    plugin.journalModal.release();
    await plugin.openRandomMemory();
    expect(open).toHaveBeenCalledTimes(2);
  });
});

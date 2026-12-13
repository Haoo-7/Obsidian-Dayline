import { afterEach, describe, expect, it, vi } from 'vitest';
import moment from 'moment';
import { JournalIndex, normalizeLocation, resolveJournalDate, startJournalIndexLoad, waitForJournalIndexStartup } from '../src/journal-index';

function makeApp(files: any[]) {
  const byPath = new Map(files.map((file) => [file.path, file]));
  return {
    vault: {
      getMarkdownFiles: () => files,
      getAbstractFileByPath: (path: string) => byPath.get(path),
      cachedRead: async (file: any) => file.content,
    },
    metadataCache: {
      getFileCache: (file: any) => ({
        frontmatter: file.frontmatter,
        embeds: file.embeds ?? [],
        tags: file.tags ?? [],
        headings: file.headings ?? [],
      }),
    },
  };
}

describe('journal index', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('indexes and refreshes a custom format independently of core Daily Notes', async () => {
    vi.stubGlobal('window', { moment });
    const files = [
      { path: 'Journal/26/11/03 entry.md', name: '03 entry.md', frontmatter: {}, content: 'Custom' },
      { path: 'Journal/2026-11-04.md', name: '2026-11-04.md', frontmatter: {}, content: 'ISO' },
      { path: 'Journal/Other.md', name: 'Other.md', frontmatter: { date: '2026-11-05' }, content: 'Unrelated' },
    ];
    const index = new JournalIndex(makeApp(files));
    const settings = { dailyFolder: 'Journal', dailyNoteFormat: 'YY/MM/DD [entry]' };
    await index.ensureReady(settings);
    expect(index.getEntries().map(({ path, date }) => ({ path, date }))).toEqual([
      { path: 'Journal/26/11/03 entry.md', date: '2026-11-03' },
    ]);
    settings.dailyNoteFormat = 'YYYY-MM-DD';
    await index.ensureReady(settings);
    expect(index.getEntries().some(entry => entry.path === 'Journal/2026-11-04.md')).toBe(true);
  });

  it.each(['Official', ''])('indexes official formatted paths in folder %j without claiming unrelated folders', async (folder) => {
    vi.stubGlobal('window', { moment });
    const prefix = folder ? `${folder}/` : '';
    const files = [
      { path: `${prefix}2026/10/21 entry.md`, name: '21 entry.md', frontmatter: {}, content: 'A daily note' },
      { path: 'Custom/2026-10-22.md', name: '2026-10-22.md', frontmatter: {}, content: 'Custom' },
      { path: 'Notes/2026-10-23.md', name: '2026-10-23.md', frontmatter: {}, content: 'Unrelated' },
    ];
    const app = { ...makeApp(files), internalPlugins: { getPluginById: () => ({
      enabled: true, instance: { options: { folder, format: 'YYYY/MM/DD [entry]' } },
    }) } };
    const index = new JournalIndex(app);

    await index.refresh({ dailyFolder: 'Custom', followDailyNotes: true, journalSources: [
      { id: 'daily', type: 'daily', path: 'Custom' },
    ] });

    expect(index.getEntries().map(({ path, date }) => ({ path, date }))).toEqual([
      { path: `${prefix}2026/10/21 entry.md`, date: '2026-10-21' },
    ]);
  });

  it('starts the initial rebuild in the background and reports completion later', async () => {
    let resolveLoad: (() => void) | undefined;
    let completed = false;
    let failed = false;
    const load = new Promise<void>((resolve) => { resolveLoad = resolve; });

    expect(startJournalIndexLoad(() => load, () => { completed = true; }, () => { failed = true; })).toBeUndefined();
    expect(completed).toBe(false);
    expect(failed).toBe(false);

    resolveLoad?.();
    await load;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(completed).toBe(true);
    expect(failed).toBe(false);
  });

  it('preserves external sources that overlap the effective native folder and their date priority', async () => {
    vi.stubGlobal('window', { moment });
    const files = [
      { path: 'Official/2026/10/21 entry.md', name: '21 entry.md', frontmatter: { recorded: '2026-10-20', date: '2020-01-01' }, content: 'Daily' },
      { path: 'Official/imported.md', name: 'imported.md', frontmatter: { imported: '2026-10-19', date: '2020-01-01' }, content: 'Imported' },
    ];
    const app = { ...makeApp(files), internalPlugins: { getPluginById: () => ({
      enabled: true, instance: { options: { folder: 'Official', format: 'YYYY/MM/DD [entry]' } },
    }) } };
    const index = new JournalIndex(app);
    const settings = { followDailyNotes: true, dailyFolder: 'Custom', journalSources: [
      { id: 'daily', path: 'Custom', type: 'daily' as const, dateField: 'recorded' },
      { id: 'import', path: 'Official', type: 'external' as const, dateField: 'imported' },
    ] };

    await index.refresh(settings);

    expect(index.getEntries().map(({ path, date, sourceId }) => ({ path, date, sourceId }))).toEqual([
      { path: 'Official/2026/10/21 entry.md', date: '2026-10-20', sourceId: 'daily' },
      { path: 'Official/imported.md', date: '2026-10-19', sourceId: 'import' },
    ]);
    app.internalPlugins.getPluginById = () => ({ enabled: false, instance: { options: { folder: 'Official', format: 'YYYY/MM/DD [entry]' } } });
    await index.ensureReady(settings);
    expect(index.getEntries().map(({ path, date, sourceId }) => ({ path, date, sourceId }))).toEqual([
      { path: 'Official/imported.md', date: '2026-10-19', sourceId: 'import' },
      { path: 'Official/2026/10/21 entry.md', date: '2020-01-01', sourceId: 'import' },
    ]);
  });

  it('refreshes a ready index when core Daily Notes changes its folder and format', async () => {
    vi.stubGlobal('window', { moment });
    const files = [
      { path: 'Old/2026-10-21.md', name: '2026-10-21.md', frontmatter: {}, content: 'Old' },
      { path: 'New/2026/10/22 entry.md', name: '22 entry.md', frontmatter: {}, content: 'New' },
    ];
    const core = { enabled: true, instance: { options: { folder: 'Old', format: 'YYYY-MM-DD' } } };
    const app = { ...makeApp(files), internalPlugins: { getPluginById: () => core } };
    const index = new JournalIndex(app);
    const settings = { followDailyNotes: true };
    await index.ensureReady(settings);
    expect(index.getEntries().map((entry) => entry.path)).toEqual(['Old/2026-10-21.md']);

    core.instance.options = { folder: 'New', format: 'YYYY/MM/DD [entry]' };
    await Promise.all([index.ensureReady(settings), index.ensureReady(settings)]);
    expect(index.getEntries().map((entry) => entry.path)).toEqual(['New/2026/10/22 entry.md']);
  });

  it('overlaps bounded journal reads during a full rebuild', async () => {
    const files = Array.from({ length: 6 }, (_, index) => ({
      path: `Calendar/Daily/2026-07-${String(index + 1).padStart(2, '0')}.md`,
      name: `2026-07-${String(index + 1).padStart(2, '0')}.md`,
      frontmatter: {},
      content: `# Day ${index + 1}`,
    }));
    const app: any = makeApp(files);
    let activeReads = 0;
    let maxActiveReads = 0;
    app.vault.cachedRead = async (file: any) => {
      activeReads += 1;
      maxActiveReads = Math.max(maxActiveReads, activeReads);
      await new Promise<void>((resolve) => setTimeout(resolve, 1));
      activeReads -= 1;
      return file.content;
    };

    const index = new JournalIndex(app, () => undefined);
    await index.refresh({ dailyFolder: 'Calendar/Daily' });

    expect(maxActiveReads).toBeGreaterThan(1);
    expect(maxActiveReads).toBeLessThanOrEqual(4);
    expect(index.getEntries()).toHaveLength(files.length);
  });

  it('does not wait for a resolved event after Obsidian has already initialized metadata', async () => {
    const app: any = makeApp([]);
    app.metadataCache.initialized = true;
    app.metadataCache.on = () => {
      throw new Error('an initialized metadata cache must not subscribe again');
    };
    app.workspace = {
      onLayoutReady: (callback: () => void) => callback(),
    };

    await expect(waitForJournalIndexStartup(app)).resolves.toBeUndefined();
  });

  it('waits for metadata and layout before the desktop startup rebuild reads embeds', async () => {
    const file: any = {
      path: 'Calendar/Daily/2026-07-23.md',
      name: '2026-07-23.md',
      frontmatter: {},
      content: '# July 23',
      embeds: [],
    };
    let resolveMetadata: (() => void) | undefined;
    let resolveLayout: (() => void) | undefined;
    const app: any = makeApp([file]);
    app.metadataCache.initialized = false;
    app.metadataCache.on = (_event: string, callback: () => void) => { resolveMetadata = callback; return { id: 'metadata-ready' }; };
    app.metadataCache.offref = () => undefined;
    app.workspace = { onLayoutReady: (callback: () => void) => { resolveLayout = callback; } };
    const index = new JournalIndex(app, () => undefined);

    const startup = waitForJournalIndexStartup(app).then(() => index.refresh({ dailyFolder: 'Calendar/Daily' }));
    await Promise.resolve();
    expect(index.getEntries()).toEqual([]);

    file.embeds = [{ link: '039A0033.jpg', original: '![[039A0033.jpg|240]]' }, { link: '039A0094.jpg' }];
    resolveMetadata?.();
    await Promise.resolve();
    expect(index.getEntries()).toEqual([]);

    resolveLayout?.();
    await startup;
    expect(index.getEntries()[0]?.attachments).toEqual(['039A0033.jpg', '039A0094.jpg']);
    expect(index.getEntries()[0]?.media?.[0]).toMatchObject({ link: '[[039A0033.jpg|240]]', normalizedLink: '039A0033.jpg' });
  });

  it('uses configured date fields before aliases and filename dates', () => {
    expect(resolveJournalDate('random.md', { importedAt: '2026-07-18T08:00:00+08:00', date: '2020-01-01' }, 'importedAt').date).toBe('2026-07-18');
    expect(resolveJournalDate('2026-07-18 note.md', {}).date).toBe('2026-07-18');
    expect(resolveJournalDate('2026-02-30.md', {}).reason).toBe('invalid-date');
  });

  it('falls back to the file name when a generic date field is empty or unparseable', () => {
    for (const value of [null, '', '<% tp.date.now() %>', '[[2024-03-05]]', '2024/03/05']) {
      expect(resolveJournalDate('2024-03-05.md', { date: value })).toEqual({ date: '2024-03-05' });
    }
    expect(resolveJournalDate('2024-03-05.md', { date: null, creationDate: '2024-03-05' }).date).toBe('2024-03-05');
    expect(resolveJournalDate('note.md', { date: '[[2024-03-05]]' }).date).toBe('2024-03-05');
    // A user-configured date field stays strict instead of silently falling back.
    expect(resolveJournalDate('2024-03-05.md', { importedAt: '' }, 'importedAt')).toEqual({ date: null, reason: 'invalid-date' });
  });

  it('keeps entries dated by file name instead of dropping them from the calendar', async () => {
    const files = [
      { path: 'Calendar/Daily/2024-03-05.md', name: '2024-03-05.md', frontmatter: { date: null }, content: '# Empty date' },
      { path: 'Calendar/Daily/2024-03-06.md', name: '2024-03-06.md', frontmatter: { date: '2024/03/06' }, content: '# Slashes' },
      { path: 'Calendar/Daily/2024-03-07.md', name: '2024-03-07.md', frontmatter: { date: '<% tp.date.now() %>' }, content: '# Template' },
    ];
    const index = new JournalIndex(makeApp(files), () => undefined);
    await index.refresh({ dailyFolder: 'Calendar/Daily' });

    expect(index.getEntries().map((entry) => entry.date)).toEqual(['2024-03-07', '2024-03-06', '2024-03-05']);
    expect(index.getDiagnostics()).toEqual([]);
  });

  it('prefers a non-empty frontmatter title, then H1, then the filename', async () => {
    const files = [
      {
        path: 'Calendar/Daily/2026-07-20.md',
        name: '2026-07-20.md',
        frontmatter: { title: 'Frontmatter title' },
        content: '# Heading title\nBody',
      },
      {
        path: 'Calendar/Daily/2026-07-21.md',
        name: '2026-07-21.md',
        frontmatter: { title: '   ' },
        content: '# Heading fallback\nBody',
      },
      {
        path: 'Calendar/Daily/2026-07-22.md',
        name: '2026-07-22.md',
        frontmatter: { title: '   ' },
        content: 'Body without a heading',
      },
    ];
    const index = new JournalIndex(makeApp(files), () => undefined);
    await index.refresh({ dailyFolder: 'Calendar/Daily' });

    expect(index.getEntries().map((entry) => entry.title)).toEqual([
      '2026-07-22',
      'Heading fallback',
      'Frontmatter title',
    ]);
  });

  it('marks only a frontmatter title as explicit, so generic wording stays distinguishable', async () => {
    const files = [
      {
        path: 'Calendar/Daily/2026-07-20.md',
        name: '2026-07-20.md',
        frontmatter: { title: 'Freewrite' },
        content: 'Body',
      },
      {
        path: 'Calendar/Daily/2026-07-21.md',
        name: '2026-07-21.md',
        frontmatter: {},
        content: '# Freewrite\nBody',
      },
    ];
    const index = new JournalIndex(makeApp(files), () => undefined);
    await index.refresh({ dailyFolder: 'Calendar/Daily' });

    const byPath = new Map(index.getEntries().map((entry) => [entry.path, entry]));
    // The timeline's inline editor writes frontmatter, so that title is the user's.
    expect(byPath.get('Calendar/Daily/2026-07-20.md')).toMatchObject({ title: 'Freewrite', explicitTitle: true });
    // A heading can be template filler, so it stays inferable and filtered.
    expect(byPath.get('Calendar/Daily/2026-07-21.md')).toMatchObject({ title: 'Freewrite', explicitTitle: false });
  });

  it('maps external aliases, excludes undated files, and records diagnostics', async () => {
    const files = [
      {
        path: 'Imports/day.md',
        name: 'day.md',
        frontmatter: {
          creationDate: '2025-02-28T12:00:00Z',
          starred: true,
          uuid: 'abc',
          coordinates: '31.23, 121.47',
          tags: ['#Imported', 'travel'],
        },
        content: '# Imported day\nA useful memory. #Memory',
        embeds: [{ link: 'media/photo.jpg' }],
      },
      { path: 'Imports/no-date.md', name: 'no-date.md', frontmatter: {}, content: 'No date' },
      { path: 'Calendar/Daily/2024-02-29.md', name: '2024-02-29.md', frontmatter: {}, content: 'Leap day' },
    ];
    const index = new JournalIndex(makeApp(files), () => undefined);
    await index.refresh({
      journalSources: [
        { id: 'imports', path: 'Imports', type: 'external', dateField: 'creationDate' },
        { id: 'daily', path: 'Calendar/Daily', type: 'daily' },
      ],
    });
    const entries = index.getEntries();
    expect(entries).toHaveLength(2);
    expect(entries.find((entry) => entry.path === 'Imports/day.md')).toMatchObject({
      date: '2025-02-28', favorite: true, uuid: 'abc',
      location: { latitude: 31.23, longitude: 121.47 },
      sourceType: 'external',
      tags: ['imported', 'travel', 'memory'],
    });
    const imported = entries.find((entry) => entry.path === 'Imports/day.md');
    expect(imported?.searchText).toBe('# Imported day\nA useful memory. #Memory');
    expect(imported?.normalizedSearchText).toContain('imported day a useful memory. #memory');
    expect(index.getDiagnostics()).toEqual([{ path: 'Imports/no-date.md', reason: 'missing-date' }]);
  });

  it('indexes daily notes stored at the vault root without claiming nested folders', async () => {
    const files = [
      { path: '2026-07-18.md', name: '2026-07-18.md', frontmatter: {}, content: '# Root entry' },
      { path: 'Notes/2026-07-19.md', name: '2026-07-19.md', frontmatter: {}, content: '# Nested entry' },
    ];
    const index = new JournalIndex(makeApp(files), () => undefined);
    await index.refresh({ dailyFolder: '/' });

    expect(index.getEntries().map((entry) => entry.path)).toEqual(['2026-07-18.md']);
  });

  it('keeps an empty daily folder on the default so legacy settings do not flip to the root', async () => {
    const files = [
      { path: '2026-07-18.md', name: '2026-07-18.md', frontmatter: {}, content: '# Root entry' },
      { path: 'Calendar/Daily/2026-07-19.md', name: '2026-07-19.md', frontmatter: {}, content: '# Daily entry' },
    ];
    const index = new JournalIndex(makeApp(files), () => undefined);
    await index.refresh({ dailyFolder: '' });

    expect(index.getEntries().map((entry) => entry.path)).toEqual(['Calendar/Daily/2026-07-19.md']);
  });

  it('treats a "/" source as the top level only and still indexes nested sources', async () => {
    const files = [
      { path: 'note.md', name: 'note.md', frontmatter: { creationDate: '2026-07-18' }, content: '# Root import' },
      { path: 'Deep/2026-07-19.md', name: '2026-07-19.md', frontmatter: {}, content: '# Nested daily' },
      { path: 'Other/2026-07-20.md', name: '2026-07-20.md', frontmatter: {}, content: '# Outside sources' },
    ];
    const index = new JournalIndex(makeApp(files), () => undefined);
    await index.refresh({
      journalSources: [
        { id: 'root-imports', path: '/', type: 'external', dateField: 'creationDate' },
        { id: 'deep', path: 'Deep', type: 'daily' },
      ],
    });

    const entries = index.getEntries();
    expect(entries.map((entry) => entry.path).sort()).toEqual(['Deep/2026-07-19.md', 'note.md']);
    expect(entries.find((entry) => entry.path === 'note.md')).toMatchObject({
      date: '2026-07-18', sourceId: 'root-imports', sourceType: 'external',
    });
  });

  it('rejects out-of-range location coordinates', () => {
    expect(normalizeLocation({
      location: { latitude: 91, longitude: 181 },
      coordinates: '91, 181',
    })).toBeUndefined();
    expect(normalizeLocation({
      latitude: '31.23',
      longitude: '121.47',
    })).toEqual({ latitude: 31.23, longitude: 121.47 });
  });

  it('discards a stale single-file read when a newer refresh wins', async () => {
    const file = {
      path: 'Calendar/Daily/2026-07-18.md',
      name: '2026-07-18.md',
      frontmatter: {},
      content: '# first',
    };
    let reads = 0;
    let releaseFirst: (() => void) | undefined;
    const app = {
      vault: {
        getMarkdownFiles: () => [file],
        getAbstractFileByPath: (path: string) => path === file.path ? file : undefined,
        cachedRead: async (current: any) => {
          const content = current.content;
          reads += 1;
          if (reads === 1) {
            await new Promise<void>((resolve) => { releaseFirst = resolve; });
          }
          return content;
        },
      },
      metadataCache: {
        getFileCache: (current: any) => ({ frontmatter: current.frontmatter, embeds: [] }),
      },
    };
    const index = new JournalIndex(app, () => undefined);
    const settings = { dailyFolder: 'Calendar/Daily' };

    const first = index.refreshFile(file.path, settings);
    await Promise.resolve();
    file.content = '# second';
    const second = index.refreshFile(file.path, settings);
    await second;
    releaseFirst?.();
    await first;

    expect(index.getEntries()[0]?.title).toBe('second');
  });

  it('does not reuse a completed file refresh generation while older work is pending', async () => {
    const file = {
      path: 'Calendar/Daily/2026-07-18.md',
      name: '2026-07-18.md',
      frontmatter: {},
      content: '# oldest',
    };
    const releases: Array<() => void> = [];
    let reads = 0;
    const app = makeApp([file]);
    app.vault.cachedRead = async (current: any) => {
      const content = current.content;
      reads += 1;
      if (reads === 1 || reads === 3) await new Promise<void>((resolve) => releases.push(resolve));
      return content;
    };
    const index = new JournalIndex(app, () => undefined);
    const settings = { dailyFolder: 'Calendar/Daily' };

    const oldest = index.refreshFile(file.path, settings);
    await Promise.resolve();
    file.content = '# middle';
    await index.refreshFile(file.path, settings);
    file.content = '# newest';
    const newest = index.refreshFile(file.path, settings);
    await Promise.resolve();
    releases[0]?.();
    await oldest;
    releases[1]?.();
    await newest;

    expect(index.getEntries()[0]?.title).toBe('newest');
  });

  it('commits an explicit rebuild even when a file refresh arrives during the rebuild', async () => {
    const oldFile = { path: 'Old/2026-07-18.md', name: '2026-07-18.md', frontmatter: {}, content: '# old' };
    const newFile = { path: 'New/2026-07-19.md', name: '2026-07-19.md', frontmatter: {}, content: '# new' };
    const unrelated = { path: 'Other/readme.md', name: 'readme.md', frontmatter: {}, content: '# other' };
    const app = makeApp([oldFile, newFile, unrelated]);
    let releaseNewRead: (() => void) | undefined;
    app.vault.cachedRead = async (file: any) => {
      if (file === newFile && !releaseNewRead) await new Promise<void>((resolve) => { releaseNewRead = resolve; });
      return file.content;
    };
    const index = new JournalIndex(app, () => undefined);
    await index.refresh({ dailyFolder: 'Old' });

    const rebuild = index.refresh({ dailyFolder: 'New' });
    await Promise.resolve();
    await index.refreshFile(unrelated.path, { dailyFolder: 'New' });
    releaseNewRead?.();
    await rebuild;

    expect(index.sources).toMatchObject([{ id: 'daily', path: 'New' }]);
    expect(index.getEntries()).toMatchObject([{ path: newFile.path }]);
  });

  it('prevents an old-settings file refresh from overriding a completed rebuild', async () => {
    const oldFile = { path: 'Old/2026-07-18.md', name: '2026-07-18.md', frontmatter: {}, content: '# old' };
    const newFile = { path: 'New/2026-07-19.md', name: '2026-07-19.md', frontmatter: {}, content: '# new' };
    const app = makeApp([oldFile, newFile]);
    let releaseFirstNewRead: (() => void) | undefined;
    let releaseOldRefresh: (() => void) | undefined;
    let newReads = 0;
    app.vault.cachedRead = async (file: any) => {
      if (file === newFile && newReads++ === 0) {
        await new Promise<void>((resolve) => { releaseFirstNewRead = resolve; });
      } else if (file === oldFile && releaseFirstNewRead) {
        await new Promise<void>((resolve) => { releaseOldRefresh = resolve; });
      }
      return file.content;
    };
    const index = new JournalIndex(app, () => undefined);
    await index.refresh({ dailyFolder: 'Old' });

    const rebuild = index.refresh({ dailyFolder: 'New' });
    await Promise.resolve();
    const staleFileRefresh = index.refreshFile(oldFile.path, { dailyFolder: 'Old' });
    await Promise.resolve();
    releaseFirstNewRead?.();
    await rebuild;
    releaseOldRefresh?.();
    await staleFileRefresh;

    expect(index.sources).toMatchObject([{ id: 'daily', path: 'New' }]);
    expect(index.getEntries()).toMatchObject([{ path: newFile.path }]);
  });

  it('always includes the daily source and appends enabled external sources without duplicate paths', () => {
    const index = new JournalIndex(makeApp([]), () => undefined);

    expect(index.resolveSources({
      dailyFolder: 'Calendar/Daily',
      journalSources: [{ id: 'imports', path: 'Imports', type: 'external' }],
    })).toMatchObject([
      { id: 'daily', path: 'Calendar/Daily', type: 'daily' },
      { id: 'imports', path: 'Imports', type: 'external' },
    ]);
    expect(index.resolveSources({
      dailyFolder: 'Calendar/Daily',
      journalSources: [
        { id: 'custom-daily', path: 'Journal', type: 'daily' },
        { id: 'duplicate', path: 'Journal/', type: 'external' },
        { id: 'disabled', path: 'Disabled', type: 'external', enabled: false },
      ],
    })).toMatchObject([{ id: 'custom-daily', path: 'Journal', type: 'daily' }]);
  });

  it('deduplicates diagnostics by path and clears them when the file becomes valid', async () => {
    const file = { path: 'Calendar/Daily/no-date.md', name: 'no-date.md', frontmatter: {} as Record<string, unknown>, content: 'body' };
    const index = new JournalIndex(makeApp([file]), () => undefined);
    const settings = { dailyFolder: 'Calendar/Daily' };

    await index.refreshFile(file.path, settings);
    await index.refreshFile(file.path, settings);
    expect(index.getDiagnostics()).toEqual([{ path: file.path, reason: 'missing-date' }]);

    file.frontmatter.date = '2026-07-18';
    await index.refreshFile(file.path, settings);
    expect(index.getDiagnostics()).toEqual([]);
  });

  it('reuses the sorted entry snapshot until indexed data changes', async () => {
    const file = { path: 'Calendar/Daily/2026-07-18.md', name: '2026-07-18.md', frontmatter: {}, content: '# first' };
    const index = new JournalIndex(makeApp([file]), () => undefined);
    const settings = { dailyFolder: 'Calendar/Daily' };
    await index.refresh(settings);

    const first = index.getEntries();
    expect(index.getEntries()).toBe(first);

    file.content = '# changed';
    await index.refreshFile(file.path, settings);
    expect(index.getEntries()).not.toBe(first);
  });

  it('treats a null mood lookup as a deletion tombstone instead of reviving frontmatter', async () => {
    const file = {
      path: 'Calendar/Daily/2026-07-18.md',
      name: '2026-07-18.md',
      frontmatter: { mood: 2 },
      content: '# day',
    };
    const index = new JournalIndex(makeApp([file]), () => null);

    await index.refresh({ dailyFolder: 'Calendar/Daily' });

    expect(index.getEntries()[0]?.mood).toBeUndefined();
  });

  it('emits a file-scoped change with the previous and refreshed entries', async () => {
    const file = {
      path: 'Calendar/Daily/2026-07-18.md',
      name: '2026-07-18.md',
      frontmatter: {},
      content: '# first',
    };
    const index = new JournalIndex(makeApp([file]), () => undefined);
    const changes: any[] = [];
    index.subscribe((_, change) => changes.push(change));

    await index.refresh({ dailyFolder: 'Calendar/Daily' });
    file.content = '# second';
    await index.refreshFile(file.path, { dailyFolder: 'Calendar/Daily' });

    expect(changes).toMatchObject([
      { type: 'full' },
      { type: 'file', previous: { title: 'first' }, entry: { title: 'second', date: '2026-07-18' } },
    ]);
  });

  it('deduplicates concurrent initial refreshes for mobile activation', async () => {
    const file = {
      path: 'Calendar/Daily/2026-07-18.md',
      name: '2026-07-18.md',
      frontmatter: {},
      content: '# day',
    };
    let reads = 0;
    const app = makeApp([file]);
    app.vault.cachedRead = async (current: any) => {
      reads += 1;
      await Promise.resolve();
      return current.content;
    };
    const index = new JournalIndex(app, () => undefined);
    const settings = { dailyFolder: 'Calendar/Daily' };

    await Promise.all([index.ensureReady(settings), index.ensureReady(settings)]);

    expect(reads).toBe(1);
    expect(index.isReady).toBe(true);
    expect(index.getEntries()).toHaveLength(1);
  });

  it('retries initial readiness after a file mutation invalidates the first rebuild', async () => {
    const file = {
      path: 'Calendar/Daily/2026-07-18.md',
      name: '2026-07-18.md',
      frontmatter: {},
      content: '# updated during startup',
    };
    let reads = 0;
    let releaseFirstRead: (() => void) | undefined;
    const app = makeApp([file]);
    app.vault.cachedRead = async (current: any) => {
      reads += 1;
      if (reads === 1) await new Promise<void>((resolve) => { releaseFirstRead = resolve; });
      return current.content;
    };
    const index = new JournalIndex(app, () => undefined);
    const settings = { dailyFolder: 'Calendar/Daily' };

    const ready = index.ensureReady(settings);
    await Promise.resolve();
    const mutation = index.refreshFile(file.path, settings);
    releaseFirstRead?.();
    await Promise.all([ready, mutation]);

    expect(index.isReady).toBe(true);
    expect(index.getEntries()).toMatchObject([{ path: file.path, title: 'updated during startup' }]);
    expect(reads).toBeGreaterThanOrEqual(3);
  });

  it('waits for initial readiness and then applies the newest explicit settings refresh', async () => {
    const daily = { path: 'Calendar/Daily/2026-07-18.md', name: '2026-07-18.md', frontmatter: {}, content: '# daily' };
    const imported = { path: 'Imports/2026-07-19.md', name: '2026-07-19.md', frontmatter: {}, content: '# imported' };
    let releaseFirstRead: (() => void) | undefined;
    let reads = 0;
    const app = makeApp([daily, imported]);
    app.vault.cachedRead = async (file: any) => {
      reads += 1;
      if (reads === 1) await new Promise<void>((resolve) => { releaseFirstRead = resolve; });
      return file.content;
    };
    const index = new JournalIndex(app, () => undefined);
    const initial = index.ensureReady({ dailyFolder: 'Calendar/Daily' });
    await Promise.resolve();
    expect(index.isReady).toBe(false);
    const latest = index.refresh({ dailyFolder: 'Imports' });
    releaseFirstRead?.();
    await Promise.all([initial, latest]);

    expect(index.isReady).toBe(true);
    expect(index.sources).toMatchObject([{ path: 'Imports' }]);
    expect(index.getEntries()).toMatchObject([{ path: 'Imports/2026-07-19.md' }]);
  });

  it('keeps the renamed entry generation ahead of an in-flight refresh', async () => {
    const oldFile = {
      path: 'Calendar/Daily/2026-07-18.md',
      name: '2026-07-18.md',
      frontmatter: {},
      content: '# original',
    };
    const newFile = {
      path: 'Calendar/Daily/renamed.md',
      name: 'renamed.md',
      frontmatter: { date: '2026-07-18' },
      content: '# renamed',
    };
    const files = [oldFile];
    const byPath = new Map([[oldFile.path, oldFile as any]]);
    const app = {
      vault: {
        getMarkdownFiles: () => files,
        getAbstractFileByPath: (path: string) => byPath.get(path),
        cachedRead: async (file: any) => file.content,
      },
      metadataCache: {
        getFileCache: (file: any) => ({ frontmatter: file.frontmatter, embeds: [] }),
      },
    };
    const index = new JournalIndex(app, () => ({
      score: 2,
      labels: [],
      recordedAt: '2026-07-18T00:00:00.000Z',
      updatedAt: '2026-07-18T00:00:00.000Z',
    }));
    await index.refresh({ dailyFolder: 'Calendar/Daily' });
    files.splice(0, 1, newFile);
    byPath.delete(oldFile.path);
    byPath.set(newFile.path, newFile);
    index.renameFile(oldFile.path, newFile.path);
    await index.refreshFile(newFile.path, { dailyFolder: 'Calendar/Daily' });

    expect(index.getEntries()[0]).toMatchObject({ path: newFile.path, mood: { score: 2 } });
  });

  it('does not take a heading inside a fenced code block for the title', async () => {
    const files = [
      {
        path: 'Calendar/Daily/2026-07-20.md',
        name: '2026-07-20.md',
        frontmatter: {},
        content: '```sh\n# install deps\n```\nBody only',
      },
      {
        path: 'Calendar/Daily/2026-07-21.md',
        name: '2026-07-21.md',
        frontmatter: {},
        content: '```sh\n# install deps\n```\n# Real title\nBody',
      },
    ];
    const index = new JournalIndex(makeApp(files), () => undefined);
    await index.refresh({ dailyFolder: 'Calendar/Daily' });

    const titles = new Map(index.getEntries().map((entry) => [entry.path, entry.title]));
    expect(titles.get('Calendar/Daily/2026-07-20.md')).toBe('2026-07-20');
    expect(titles.get('Calendar/Daily/2026-07-21.md')).toBe('Real title');
  });

  it('prefers the cached level-1 heading when Obsidian already found one', async () => {
    const files = [
      {
        path: 'Calendar/Daily/2026-07-22.md',
        name: '2026-07-22.md',
        frontmatter: {},
        content: '```sh\n# install deps\n```\n# Real title',
        headings: [{ heading: 'Cached title', level: 1 }],
      },
    ];
    const index = new JournalIndex(makeApp(files), () => undefined);
    await index.refresh({ dailyFolder: 'Calendar/Daily' });

    expect(index.getEntries()[0]?.title).toBe('Cached title');
  });

  it('ignores a mood value that is not exactly a supported score', async () => {
    const files = [
      { path: 'Calendar/Daily/2026-07-18.md', name: '2026-07-18.md', frontmatter: { mood: '1 good' }, content: '# x' },
      { path: 'Calendar/Daily/2026-07-19.md', name: '2026-07-19.md', frontmatter: { mood: '1' }, content: '# y' },
    ];
    const index = new JournalIndex(makeApp(files), () => undefined);
    await index.refresh({ dailyFolder: 'Calendar/Daily' });

    const moods = new Map(index.getEntries().map((entry) => [entry.path, entry.mood]));
    expect(moods.get('Calendar/Daily/2026-07-18.md')).toBeUndefined();
    expect(moods.get('Calendar/Daily/2026-07-19.md')).toMatchObject({ score: 1 });
  });

  it('keeps one entry per path when a rename lands on a path a metadata event already indexed', async () => {
    const oldFile = { path: 'Calendar/Daily/2026-07-01.md', name: '2026-07-01.md', frontmatter: {}, content: 'old' };
    const newFile = { path: 'Calendar/Daily/2026-07-02.md', name: '2026-07-02.md', frontmatter: {}, content: 'new' };
    const index = new JournalIndex(makeApp([oldFile, newFile]), () => undefined);
    const settings = { dailyFolder: 'Calendar/Daily' };
    await index.refresh(settings);

    // A metadata event for the destination can arrive before the rename.
    await index.refreshFile(newFile.path, settings);
    index.renameFile(oldFile.path, newFile.path);
    await index.refreshFile(newFile.path, settings);

    expect(index.getEntries().filter((entry) => entry.path === newFile.path)).toHaveLength(1);

    index.removeFile(newFile.path);
    expect(index.getEntries()).toEqual([]);
  });

  it('does not accumulate paths or copy snapshots for events it does not index', async () => {
    const note = { path: 'Calendar/Daily/2026-07-18.md', name: '2026-07-18.md', frontmatter: {}, content: '# a' };
    const index = new JournalIndex(makeApp([note]), () => undefined);
    await index.refresh({ dailyFolder: 'Calendar/Daily' });

    const before = index.getEntries();
    const versionBefore = index.version;
    // A bulk sync deletes files that were never journal notes.
    for (let i = 0; i < 1000; i++) index.removeFile(`Attachments/photo-${i}.jpg`);

    expect(index.version).toBe(versionBefore);
    expect(index.getEntries()).toBe(before);
    expect((index as any).mutatedPaths.size).toBe(0);
    expect((index as any).fileRefreshTokens.size).toBe(0);
  });

  it('keeps a destination entry when a rename has no old entry to move', async () => {
    const oldFile = { path: 'Inbox/2026-07-01.md', name: '2026-07-01.md', frontmatter: {}, content: 'old' };
    const newFile = { path: 'Calendar/Daily/2026-07-02.md', name: '2026-07-02.md', frontmatter: {}, content: 'new' };
    const index = new JournalIndex(makeApp([oldFile, newFile]), () => undefined);
    const settings = { dailyFolder: 'Calendar/Daily' };
    await index.refresh(settings);

    // The destination is already indexed, but the source path never was, so
    // there is nothing to move and the destination must stay visible.
    index.renameFile(oldFile.path, newFile.path);

    expect(index.getEntry(newFile.path)).toBeDefined();
    expect(index.getEntries().map((entry) => entry.path)).toEqual([newFile.path]);
    expect(index.getEntriesInDateRange('2026-07-02', '2026-07-02')).toHaveLength(1);
  });

  it('reads tags, title and search text from one frontmatter version', async () => {
    const file = {
      path: 'Calendar/Daily/2026-07-18.md',
      name: '2026-07-18.md',
      frontmatter: { title: 'First', tags: ['old'], location: { name: 'Paris' } } as Record<string, unknown>,
      content: '# body',
    };
    let releaseRead: (() => void) | undefined;
    const app = makeApp([file]);
    app.vault.cachedRead = async () => {
      await new Promise<void>((resolve) => { releaseRead = resolve; });
      return file.content;
    };
    const index = new JournalIndex(app, () => undefined);

    const rebuilding = index.refresh({ dailyFolder: 'Calendar/Daily' });
    await vi.waitFor(() => expect(releaseRead).toBeTypeOf('function'));
    // Mutate the live record, including a nested value, while the read is pending.
    file.frontmatter.title = 'Second';
    file.frontmatter.tags = ['new'];
    (file.frontmatter.location as Record<string, unknown>).name = 'Tokyo';
    releaseRead?.();
    await rebuilding;

    // The snapshot is taken before the read yields, so every field — including
    // the lazily built search text and the nested location — has to agree on
    // that one version rather than mixing in the mutation.
    const entry = index.getEntries()[0];
    expect(entry.title).toBe('First');
    expect(entry.tags).toEqual(['old']);
    expect(entry.location?.name).toBe('Paris');
    const text = entry.normalizedSearchText!;
    expect(text).toContain('first');
    expect(text).toContain('paris');
    expect(text).not.toContain('second');
    expect(text).not.toContain('tokyo');
    expect(text).not.toContain('new');
  });

  it('drops carried-over reads when the effective sources change mid-rebuild', async () => {
    const inA = { path: 'A/2026-07-01.md', name: '2026-07-01.md', frontmatter: {}, content: '# a' };
    const inB = { path: 'B/2026-07-02.md', name: '2026-07-02.md', frontmatter: {}, content: '# b' };
    const other = { path: 'A/2026-07-03.md', name: '2026-07-03.md', frontmatter: {}, content: '# c' };
    let releaseRead: (() => void) | undefined;
    const app = makeApp([inA, inB, other]);
    app.vault.cachedRead = async (file: any) => {
      if (file === inA) await new Promise<void>((resolve) => { releaseRead = resolve; });
      return file.content;
    };
    // The settings object never changes; the native Daily Notes folder does, so
    // the effective sources move while a rebuild is in flight.
    const core = { enabled: true, instance: { options: { folder: 'A', format: 'YYYY-MM-DD' } } };
    (app as any).internalPlugins = { getPluginById: () => core };
    const index = new JournalIndex(app, () => undefined);
    const settings = { followDailyNotes: true };

    const rebuilding = index.refresh(settings);
    await vi.waitFor(() => expect(releaseRead).toBeTypeOf('function'));
    core.instance.options.folder = 'B';
    releaseRead?.();
    // An unrelated delete interrupts the pass, so it retries and reuses reads.
    index.removeFile(other.path);
    await rebuilding;

    expect(index.getEntries().map((entry) => entry.path)).toEqual(['B/2026-07-02.md']);
  });

  it('re-reads carried entries when a source changes how it resolves dates', async () => {
    const note = {
      path: 'Journal/Ext/note.md',
      name: 'note.md',
      frontmatter: { date: '2026-07-01', when: '2026-08-02' },
      content: '# n',
    };
    const unrelated = { path: 'Other/x.md', name: 'x.md', frontmatter: {}, content: '# x' };
    let releaseRead: (() => void) | undefined;
    let blocked = false;
    const app = makeApp([note, unrelated]);
    app.vault.cachedRead = async (file: any) => {
      // Only the first read blocks; the retry has to be able to finish.
      if (file === note && !blocked) {
        blocked = true;
        await new Promise<void>((resolve) => { releaseRead = resolve; });
      }
      return file.content;
    };
    const index = new JournalIndex(app, () => undefined);
    // The candidate set never changes; only the field the source reads the date
    // from does, so reusing a carried entry would keep the old date.
    // A nested folder, so the source is not deduplicated against the daily one.
    const sources = [{ id: 'x', path: 'Journal/Ext', type: 'external' as const, dateField: 'date' }];
    const settings = { dailyFolder: 'Journal', journalSources: sources };

    const rebuilding = index.refresh(settings);
    await vi.waitFor(() => expect(releaseRead).toBeTypeOf('function'));
    sources[0].dateField = 'when';
    releaseRead?.();
    index.removeFile(unrelated.path);
    await rebuilding;

    expect(index.getEntries().map((entry) => entry.date)).toEqual(['2026-08-02']);
  });

  it('matches the longest source prefix so a nested source wins over its ancestor', async () => {
    const files = [
      { path: 'Journal/2026-07-18.md', name: '2026-07-18.md', frontmatter: {}, content: '# outer' },
      { path: 'Journal/Archive/2026-07-19.md', name: '2026-07-19.md', frontmatter: {}, content: '# inner' },
    ];
    const index = new JournalIndex(makeApp(files), () => undefined);
    await index.refresh({
      dailyFolder: 'Journal',
      journalSources: [
        { id: 'daily', path: 'Journal', type: 'daily' },
        { id: 'archive', path: 'Journal/Archive', type: 'external' },
      ],
    });

    const sources = new Map(index.getEntries().map((entry) => [entry.path, entry.sourceId]));
    expect(sources.get('Journal/2026-07-18.md')).toBe('daily');
    expect(sources.get('Journal/Archive/2026-07-19.md')).toBe('archive');
  });
});

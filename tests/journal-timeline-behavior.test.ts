// @ts-nocheck
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { installObsidianDomShim } from './setup/obsidian-dom';

vi.mock('obsidian', () => ({
  ItemView: class {
    constructor(leaf) {
      this.leaf = leaf;
      this.app = leaf?.app || {};
      this.contentEl = document.createElement('div');
      this.containerEl = document.createElement('div');
      this.containerEl.append(this.contentEl);
      document.body.append(this.containerEl);
    }
  },
  Notice: class {},
  TFile: class {},
  setIcon: vi.fn(),
}));

import { TFile } from 'obsidian';
import { JournalTimelineView } from '../src/journal-timeline-view';
import { createMediaAttachment } from '../src/media-links';
import { collectJournalPhotos } from '../src/journal-gallery';
import { collectRandomMemoryCandidates } from '../src/random-memory';
import { t } from '../src/i18n';
import { filterJournalEntries, journalEntryMatchesMediaFilter } from '../src/journal-timeline-filters';

function pointerEvent(type, clientX = 0, clientY = 0, pointerId = 1, primary = true) {
  const event = new window.Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    button: { value: 0 },
    clientX: { value: clientX },
    clientY: { value: clientY },
    pointerId: { value: pointerId },
    isPrimary: { value: primary },
  });
  return event;
}

function makeEntry(index) {
  const day = String((index % 28) + 1).padStart(2, '0');
  return {
    path: `Calendar/Daily/2026-07-${day}-${index}.md`,
    date: `2026-07-${day}`,
    title: `Entry ${index}`,
    excerpt: 'Body',
    attachments: [],
    media: [],
    tags: [],
    sourceId: 'daily',
    sourcePath: 'Calendar/Daily',
    sourceType: 'daily',
  };
}

function makeView(entries = []) {
  let listener;
  const index = {
    isReady: true,
    sources: [{ id: 'daily', path: 'Calendar/Daily' }],
    getEntries: () => entries,
    filter: (filter = {}) => filterJournalEntries(entries, filter),
    subscribe: (callback) => { listener = callback; return () => undefined; },
    refresh: async () => undefined,
  };
  const plugin = {
    settings: { displayLanguage: 'en', showTimelineMoodTrend: false },
    capabilities: { isMobile: false },
    journalIndex: index,
    thumbnailService: { isImageLink: () => true, loadFirst: vi.fn() },
    mediaService: { loadFirstCover: vi.fn() },
    ensureJournalIndexReady: async () => undefined,
    refreshJournalViews: vi.fn(),
  };
  const view = new JournalTimelineView({ app: {} }, plugin);
  return { view, emit: () => listener?.() };
}

describe('timeline rendered behavior', () => {
  beforeAll(() => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
    Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, KeyboardEvent: dom.window.KeyboardEvent });
    // Patches this JSDOM window's prototypes; the global createEl/createDiv
    // helpers are installed by the shared setup file.
    installObsidianDomShim(dom.window as unknown as Parameters<typeof installObsidianDomShim>[0]);
  });

  beforeEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it.each([[undefined], [[]], [[createMediaAttachment('primary.png')]]])('shares photo eligibility for media row %#', row => {
    const media = row;
    const entry = { ...makeEntry(1), media, excerpt: '', attachments: ['fallback.jpg'] };
    const { view } = makeView([entry]);
    const open = vi.fn();
    view.plugin.openJournalPhotoLightbox = item => open(collectJournalPhotos(item));
    view.plugin.mediaService.loadFirstCover.mockResolvedValue({ url: 'preview' });
    view.render();
    view.contentEl.querySelector('button.journal-timeline-thumbnail').click();
    expect(open.mock.calls[0][0].map(photo => photo.attachment.link)).toEqual([row?.length ? 'primary.png' : 'fallback.jpg']);
    expect(journalEntryMatchesMediaFilter(entry, 'image')).toBe(true);
    expect(collectRandomMemoryCandidates([entry], '2027-01-01')).toEqual([entry]);
    view.onClose();
  });

  it('keeps the rendered identity when the index replaces a note before the next paint', () => {
    const entries = [makeEntry(1)];
    const original = entries[0];
    const { view } = makeView(entries);
    view.plugin.toggleJournalFavorite = vi.fn(async () => true);
    view.render();
    entries[0] = { ...original };
    view.contentEl.querySelector('.dayline-card-favorite').click();
    expect(view.plugin.toggleJournalFavorite.mock.calls[0][1]).toBe(original);
    view.onClose();
  });

  it('syncs both star states without replacing or defocusing a failed title draft', async () => {
    const entries = [{ ...makeEntry(1), favorite: false }];
    const { view } = makeView(entries);
    view.plugin.saveJournalTitle = vi.fn().mockRejectedValue(new Error('disk full'));
    view.plugin.toggleJournalFavorite = vi.fn(async () => {
      entries[0] = { ...entries[0], favorite: !entries[0].favorite };
      view.render();
      return entries[0].favorite;
    });
    view.render();
    const card = view.contentEl.querySelector('article');
    card.querySelector('h3').click();
    const input = card.querySelector('input');
    input.value = 'Pending';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await Promise.resolve();
    const star = card.querySelector('.dayline-card-favorite');
    for (const enabled of [true, false]) {
      star.click();
      await Promise.resolve();
      expect(star.getAttribute('aria-pressed')).toBe(String(enabled));
      expect(star.getAttribute('aria-label')).toBe(t(view.plugin.settings, enabled ? 'unfavorite' : 'favorite'));
      expect(card.querySelector('input')).toBe(input);
      expect(document.activeElement).toBe(input);
      expect(input.value).toBe('Pending');
      expect(card.querySelector('[role=alert]').textContent).toContain('disk full');
    }
    view.onClose();
  });

  it('keeps delegated star, context click and photo actions separate from note opening', async () => {
    const entry = { ...makeEntry(1), favorite: false, media: [createMediaAttachment('lake.jpg')] };
    const { view } = makeView([entry]);
    view.plugin.mediaService.loadFirstCover.mockResolvedValue({ url: 'preview' });
    view.plugin.openJournalPhotoLightbox = vi.fn();
    view.plugin.toggleJournalFavorite = vi.fn(async () => true);
    view.openEntry = vi.fn();
    view.render();
    const card = view.contentEl.querySelector('.journal-timeline-entry');
    card.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, button: 2 }));
    for (const selector of ['.dayline-card-favorite', '.journal-timeline-thumbnail img']) {
      const el = card.querySelector(selector);
      el.dispatchEvent(pointerEvent('pointerdown'));
      el.click();
    }
    expect(view.plugin.toggleJournalFavorite).toHaveBeenCalledWith(entry.path, entry);
    expect(view.plugin.openJournalPhotoLightbox).toHaveBeenCalledWith(entry);
    expect(view.openEntry).not.toHaveBeenCalled();
    view.onClose();
    card.querySelector('.dayline-card-favorite').click();
    expect(view.plugin.toggleJournalFavorite).toHaveBeenCalledOnce();
  });

  it('shares filters, reuses tiles, drills into one month, and restores scroll and focus', async () => {
    const entries = [1, 2, 3].map(i => ({ ...makeEntry(i), favorite: i === 2, media: [createMediaAttachment(i + '.jpg')],
      date: i === 1 ? '2026-01-03' : '2026-02-04' }));
    const { view } = makeView(entries);
    view.plugin.mediaService.loadCover = vi.fn(async () => ({ url: 'preview' }));
    view.plugin.openPhotoLightbox = vi.fn();
    view.render();
    const root = view.contentEl;
    const query = view.filterControls.query;
    root.querySelector('[data-mode=gallery]').click();
    const month = root.querySelector('.dayline-month-cover');
    expect(month.textContent).toContain('+2');
    expect(month.getAttribute('aria-label')).toContain('2');
    view.render();
    expect(root.querySelector('.dayline-month-cover')).toBe(month);
    root.scrollTop = 215;
    month.click();
    expect(root.querySelectorAll('.dayline-photo-tile')).toHaveLength(2);
    root.querySelectorAll('.dayline-photo-tile')[1].click();
    expect(view.plugin.openPhotoLightbox.mock.calls[0][0]).toHaveLength(2);
    expect(view.plugin.openPhotoLightbox.mock.calls[0][1]).toBe(1);
    root.querySelector('[data-gallery-action=back]').click();
    expect(root.scrollTop).toBe(215);
    expect(document.activeElement).toBe(root.querySelector('.dayline-month-cover'));
    view.filterButton.click();
    view.contentEl.querySelector('.f-quick-dimension[data-dimension="favoriteOnly"]').click();
    expect(root.querySelectorAll('.dayline-photo-tile')).toHaveLength(1);
    root.querySelector('[data-gallery-action=months]').click();
    expect(root.querySelectorAll('.dayline-month-cover')).toHaveLength(1);
    root.querySelector('[data-mode=list]').click();
    expect(view.filterControls.query).toBe(query);
    expect(root.querySelectorAll('.journal-timeline-entry')).toHaveLength(1);
    view.setViewMode('gallery');
    view.setDateFilter('2026-02-04');
    expect(root.querySelector('.journal-timeline-list').hidden).toBe(false);
    expect(root.querySelectorAll('.journal-timeline-entry')).toHaveLength(2);
  });

  it('mounts one page at a time and only loads intersecting images while keeping the whole lightbox set', () => {
    let observer;
    vi.stubGlobal('IntersectionObserver', class {
      constructor(notify) { this.notify = notify; observer = this; }
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    });
    const media = Array.from({ length: 101 }, (_, i) => createMediaAttachment(i + '.jpg'));
    const { view } = makeView([{ ...makeEntry(1), media }]);
    try {
      view.viewMode = 'gallery';
      view.filter.query = 'Entry';
      view.plugin.mediaService.loadCover = vi.fn(async () => ({ url: 'preview' }));
      view.plugin.openPhotoLightbox = vi.fn();
      view.render();
      const root = view.contentEl;
      const tiles = root.querySelectorAll('.dayline-photo-tile');
      expect(tiles).toHaveLength(100);
      expect(view.plugin.mediaService.loadCover).not.toHaveBeenCalled();
      observer.notify([{ target: tiles[0], isIntersecting: true }, { target: tiles[1], isIntersecting: false }], observer);
      expect(view.plugin.mediaService.loadCover).toHaveBeenCalledOnce();
      tiles[99].click();
      expect(view.plugin.openPhotoLightbox.mock.calls[0][0]).toHaveLength(101);
      const firstObserver = observer;
      root.querySelector('[data-gallery-action=more]').click();
      expect(firstObserver.disconnect).toHaveBeenCalled();
      expect(root.querySelector('.dayline-photo-tile')).toBe(tiles[0]);
      expect(root.querySelectorAll('.dayline-photo-tile')).toHaveLength(101);
      expect(root.querySelector('[data-gallery-action=more]')).toBeNull();
    } finally {
      view.onClose();
      vi.unstubAllGlobals();
    }
  });

  it('invalidates same-path previews and releases pending loads when the gallery closes', async () => {
    const entry = { ...makeEntry(1), media: [createMediaAttachment('x.jpg')] };
    const { view } = makeView([entry]);
    let finish;
    view.plugin.mediaService.loadCover = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValue({ url: 'new.jpg' });
    view.viewMode = 'gallery';
    view.render();
    const old = view.contentEl.querySelector('.dayline-month-cover img');
    view._onMediaChanged();
    view.render();
    const next = view.contentEl.querySelector('.dayline-month-cover img');
    expect(next).not.toBe(old);
    finish({ url: 'old.jpg' });
    await vi.waitFor(() => expect(next.getAttribute('src')).toBe('new.jpg'));
    expect(old.getAttribute('src')).toBeNull();
    view.onClose();
    expect(view.contentEl.querySelector('.dayline-month-cover')).toBeNull();
  });

  it('opens a timeline entry on pointerdown through the shared journal opener', async () => {
    const entry = makeEntry(1);
    const { view } = makeView([entry]);
    const file = new TFile();
    view.app.vault = { getAbstractFileByPath: vi.fn(() => file) };
    view.plugin.openJournalFile = vi.fn().mockResolvedValue(undefined);
    view.render();
    view.contentEl.querySelector('.journal-timeline-entry').dispatchEvent(pointerEvent('pointerdown'));
    await Promise.resolve();
    expect(view.app.vault.getAbstractFileByPath).toHaveBeenCalledWith(entry.path);
    expect(view.plugin.openJournalFile).toHaveBeenCalledWith(file);
  });

  it('does not open a timeline entry from the title control', async () => {
    const { view } = makeView([makeEntry(1)]);
    view.app.vault = { getAbstractFileByPath: vi.fn() };
    view.plugin.openJournalFile = vi.fn();
    view.render();
    view.contentEl.querySelector('.journal-timeline-entry-title').dispatchEvent(pointerEvent('pointerdown'));
    await Promise.resolve();
    expect(view.plugin.openJournalFile).not.toHaveBeenCalled();
  });

  it('ignores a coarse-pointer scroll when opening a timeline entry', async () => {
    const { view } = makeView([makeEntry(1)]);
    const file = new TFile();
    view.app.vault = { getAbstractFileByPath: () => file };
    view.plugin.capabilities = { isMobile: false, coarsePointer: true };
    view.plugin.openJournalFile = vi.fn().mockResolvedValue(undefined);
    view.render();
    const card = view.contentEl.querySelector('.journal-timeline-entry');
    card.dispatchEvent(pointerEvent('pointerdown', 10, 10));
    window.dispatchEvent(pointerEvent('pointermove', 10, 40));
    window.dispatchEvent(pointerEvent('pointerup', 10, 40));
    await Promise.resolve();
    expect(view.plugin.openJournalFile).not.toHaveBeenCalled();
    card.dispatchEvent(pointerEvent('pointerdown', 10, 10));
    window.dispatchEvent(pointerEvent('pointerup', 10, 10));
    await Promise.resolve();
    expect(view.plugin.openJournalFile).toHaveBeenCalledWith(file);
  });

  it('lets a title input receive Space without the title button preventing it', () => {
    const { view } = makeView([makeEntry(1)]);
    view.renderEntry(view.contentEl, makeEntry(1), 1);
    const editor = view.contentEl.querySelector('.journal-timeline-entry-title');
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const input = editor.querySelector('input');
    const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });

    input.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
  });

  it('shows Title on a title-less card and keeps the editor empty', () => {
    const entry = { ...makeEntry(1), title: '' };
    const { view } = makeView([entry]);
    view.renderEntry(view.contentEl, entry, 1);
    const titleEl = view.contentEl.querySelector('.journal-timeline-entry-title');
    expect(titleEl.classList.contains('is-placeholder')).toBe(true);
    expect(titleEl.textContent).toBe('Title');
    expect(view.contentEl.querySelector('.journal-timeline-add-title')).toBeNull();

    titleEl.click();

    expect(titleEl.classList.contains('is-editing')).toBe(true);
    expect(titleEl.classList.contains('is-placeholder')).toBe(false);
    const input = titleEl.querySelector('input');
    expect(input.value).toBe('');
    expect(input.placeholder).toBe('Title');
  });

  it('localizes the untitled title placeholder', () => {
    const entry = { ...makeEntry(1), title: '' };
    const { view } = makeView([entry]);
    view.plugin.settings.displayLanguage = 'zh';
    view.renderEntry(view.contentEl, entry, 1);
    expect(view.contentEl.querySelector('.journal-timeline-entry-title').textContent).toBe('标题');
  });

  it('loads the thumbnail belonging to the intersecting observer target', async () => {
    let observerCallback;
    globalThis.IntersectionObserver = class {
      constructor(callback) { observerCallback = callback; }
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    const entries = [makeEntry(1), makeEntry(2)];
    entries[0].attachments = ['first.jpg'];
    entries[1].attachments = ['second.jpg'];
    const { view } = makeView(entries);
    view.plugin.mediaService.loadFirstCover.mockImplementation(async (links) => ({ url: links[0].link }));
    view.renderEntry(view.contentEl, entries[0], 1);
    view.renderEntry(view.contentEl, entries[1], 1);
    const thumbnails = view.contentEl.querySelectorAll('.journal-timeline-thumbnail');

    observerCallback([{ isIntersecting: true, target: thumbnails[1] }]);
    await Promise.resolve();

    expect(view.plugin.mediaService.loadFirstCover).toHaveBeenCalledTimes(1);
    expect(view.plugin.mediaService.loadFirstCover.mock.calls[0][0][0].link).toBe('second.jpg');
  });

  it('renders a bounded first page and reveals another page on demand', () => {
    const entries = Array.from({ length: 121 }, (_, index) => makeEntry(index));
    const { view } = makeView(entries);

    view.renderList(view.contentEl, entries);
    expect(view.contentEl.querySelectorAll('.journal-timeline-entry')).toHaveLength(50);

    view.contentEl.querySelector('.journal-timeline-load-more').click();
    expect(view.contentEl.querySelectorAll('.journal-timeline-entry')).toHaveLength(100);
  });

  it('coalesces index notifications into one scheduled render', () => {
    vi.useFakeTimers();
    const { view, emit } = makeView([]);
    view.render = vi.fn();
    view.index.subscribe(() => view.scheduleRender());

    emit();
    emit();
    emit();
    expect(view.render).not.toHaveBeenCalled();
    vi.runAllTimers();

    expect(view.render).toHaveBeenCalledTimes(1);
  });

  it('debounces search input instead of re-filtering on every keystroke', async () => {
    const { view } = makeView([
      { ...makeEntry(1), title: 'Alpha entry' },
      { ...makeEntry(2), title: 'Second entry' },
    ]);
    view.render();
    const count = () => view.contentEl.querySelector('.journal-timeline-count').textContent;
    const search = view.filterControls.query;

    search.value = 'second';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));

    // The keystroke alone must not rewrite the filter or rebuild the list.
    expect(view.filter.query).toBeUndefined();
    expect(count()).toBe('2');

    await vi.waitFor(() => expect(count()).toBe('1'));
    expect(view.filter.query).toBe('second');
  });

  it('keeps an uncommitted search draft when a filter chip is changed before the debounce fires', async () => {
    const entries = [{ ...makeEntry(1), tags: ['work'] }, { ...makeEntry(2), title: 'Entry coffee', tags: ['work'] }];
    const { view } = makeView(entries);
    view.render();
    const search = view.filterControls.query;
    search.focus();
    search.value = 'coffee';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    view.filterButton.click();
    view.contentEl.querySelector('.f-quick-dimension[data-dimension="tag"]').click();
    const tagSelect = view.contentEl.querySelector('[data-picker-select="tag"]');
    tagSelect.value = 'work';
    tagSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(search.value).toBe('coffee');
    expect(view.filter.query).toBe('coffee');
    expect(view.filter.tag).toBe('work');
  });

  it('clears the search input even while it is focused when clearing all filters or removing the query chip', () => {
    const { view } = makeView([{ ...makeEntry(1), title: 'Morning sun' }, makeEntry(2)]);
    view.render();
    const search = view.filterControls.query;
    search.focus();
    search.value = 'Morning';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    view.clearFilters();
    expect(search.value).toBe('');
    expect(view.filter.query).toBeUndefined();

    search.value = 'Entry';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    view.removeFilterKey('query');
    expect(search.value).toBe('');
    expect(view.filter.query).toBeUndefined();
    expect(view.contentEl.querySelector('.f-search-clear').hidden).toBe(true);
  });

  it('defers search while composing Chinese input and clears via the search clear button', async () => {
    vi.useFakeTimers();
    try {
      const { view } = makeView([{ ...makeEntry(1), title: '阳光午后' }, makeEntry(2)]);
      view.render();
      const search = view.filterControls.query;
      const clearBtn = view.contentEl.querySelector('.f-search-clear');
      expect(clearBtn.hidden).toBe(true);

      search.focus();
      search.value = 'yang';
      search.dispatchEvent(new window.CompositionEvent('compositionstart', { bubbles: true, data: 'yang' }));
      search.dispatchEvent(new window.CompositionEvent('compositionupdate', { bubbles: true, data: 'yang' }));
      search.dispatchEvent(new window.InputEvent('input', { bubbles: true, isComposing: true, data: 'yang' }));
      vi.advanceTimersByTime(300);
      expect(view.filter.query).toBeUndefined();
      expect(view.contentEl.querySelector('.journal-timeline-count').textContent).toBe('2');

      search.value = '阳光';
      search.dispatchEvent(new window.CompositionEvent('compositionend', { bubbles: true, data: '阳光' }));
      expect(clearBtn.hidden).toBe(false);
      vi.advanceTimersByTime(200);
      expect(view.filter.query).toBe('阳光');
      expect(view.contentEl.querySelector('.journal-timeline-count').textContent).toBe('1');

      clearBtn.click();
      expect(view.filter.query).toBeUndefined();
      expect(search.value).toBe('');
      expect(clearBtn.hidden).toBe(true);
      expect(view.contentEl.querySelector('.journal-timeline-count').textContent).toBe('2');
      expect(document.activeElement).toBe(search);
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders month stats from the configured weather timezone', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-03T12:00:00Z'));
    try {
      const entries = [
        { ...makeEntry(1), date: '2026-05-01' },
        { ...makeEntry(2), date: '2026-05-02' },
        { ...makeEntry(3), date: '2026-05-03' },
        { ...makeEntry(4), date: '2026-05-04' },
      ];
      const { view } = makeView(entries);
      view.plugin.settings.weatherTimezone = 'Pacific/Kiritimati';
      view.render();

      // It is already 2026-05-04 in UTC+14, so the 4th counts as written today.
      expect(view.contentEl.querySelector('.journal-timeline-stats-summary').textContent).toBe('4 days this month');
      const card = [...view.contentEl.querySelectorAll('.journal-stat')].at(-1);
      expect(card.querySelector('.journal-stat-value').textContent).toBe('4 days');
      expect(card.querySelector('.journal-stat-label').textContent).toBe('Written this month');

      view.plugin.settings.weatherTimezone = 'Pacific/Midway';
      view.render();
      // Still 2026-05-03 in UTC-11: the 4th is in the future and not counted.
      expect(view.contentEl.querySelector('.journal-timeline-stats-summary').textContent).toBe('3 days this month');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the filter trigger and search node focused across toggles and index refreshes', () => {
    const { view } = makeView([makeEntry(1)]);
    view.render();
    const query = view.contentEl.querySelector('input[type=search]');
    const trigger = view.contentEl.querySelector('.journal-timeline-filter-row > button');
    const strip = view.contentEl.querySelector('.f-quick-strip');
    expect(strip.hidden).toBe(true);
    trigger.focus();
    trigger.click();
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(strip.hidden).toBe(false);
    trigger.click();
    expect(strip.hidden).toBe(true);
    expect(view.contentEl.querySelector('.journal-timeline-filter-menu')).toBeNull();
    query.focus();
    query.value = 'draft search';
    query.setSelectionRange(3, 5);
    view.render();
    expect(view.contentEl.querySelector('input[type=search]')).toBe(query);
    expect(document.activeElement).toBe(query);
    expect(query.selectionStart).toBe(3);
  });

  it('removes filter chips without rebuilding the toolbar and returns focus to a surviving control', () => {
    const { view } = makeView([makeEntry(1)]);
    view.filter = { from: '2026-07-01', to: '2026-07-31' };
    view.render();
    const trigger = view.contentEl.querySelector('.journal-timeline-filter-row > button');
    view.filterButton.click();
    const chip = view.contentEl.querySelector('.journal-filter-chip');
    chip.querySelector('.f-chip-x').click();
    expect(view.filter.from).toBeUndefined();
    expect(view.filter.to).toBe('2026-07-31');
    expect(view.contentEl.querySelector('.journal-timeline-filter-row > button')).toBe(trigger);
    expect(document.activeElement).toBe(view.contentEl.querySelector('.journal-filter-chip'));
    document.activeElement.querySelector('.f-chip-x').click();
    expect(document.activeElement).toBe(view.contentEl.querySelector('.f-quick-dimension[data-dimension="dateRange"]'));
    expect(view.filterMenuOpen).toBe(true);
    expect(view.filter.from).toBeUndefined();
    expect(view.filter.to).toBeUndefined();
  });

  it('groups cross-year entries by month and labels file modification times', () => {
    const entries = [
      { ...makeEntry(1), date: '2026-01-02', modifiedAt: '2026-09-01T10:00:00Z' },
      { ...makeEntry(2), date: '2025-12-31' },
    ];
    const { view } = makeView(entries);
    view.render();
    expect([...view.contentEl.querySelectorAll('.journal-timeline-month')].map(el => el.textContent))
      .toEqual(['January 2026', 'December 2025']);
    expect(view.contentEl.querySelector('article').getAttribute('aria-label')).toContain('2026');
    expect(view.contentEl.querySelector('.journal-timeline-meta').textContent).toContain('Updated');
  });

  it('preserves an active title draft through refresh and failed save, then supports retry', async () => {
    const { view } = makeView([makeEntry(1)]);
    view.plugin.saveJournalTitle = vi.fn().mockRejectedValueOnce(new Error('disk full')).mockResolvedValueOnce(undefined);
    view.render();
    view.contentEl.querySelector('.journal-timeline-entry-title').click();
    const input = view.contentEl.querySelector('.journal-timeline-entry-title input');
    input.value = 'My unsaved title';
    view.render();
    expect(view.contentEl.querySelector('.journal-timeline-entry-title input')).toBe(input);
    expect(document.activeElement).toBe(input);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await vi.waitFor(() => expect(view.contentEl.querySelector('[role=alert]')?.textContent).toContain('disk full'));
    expect(input.value).toBe('My unsaved title');
    expect(input.disabled).toBe(false);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await vi.waitFor(() => expect(view.plugin.saveJournalTitle).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(view.contentEl.querySelector('.journal-timeline-entry-title input')).toBeNull());
    expect(view.plugin.saveJournalTitle).toHaveBeenLastCalledWith(makeEntry(1).path, 'My unsaved title');
  });

  it('does not write an unchanged title on blur or a cancelled title on Escape', () => {
    const { view } = makeView([makeEntry(1)]);
    view.plugin.saveJournalTitle = vi.fn();
    view.render();
    view.contentEl.querySelector('.journal-timeline-entry-title').click();
    view.contentEl.querySelector('.journal-timeline-entry-title input').blur();
    expect(view.plugin.saveJournalTitle).not.toHaveBeenCalled();
    view.contentEl.querySelector('.journal-timeline-entry-title').click();
    const input = view.contentEl.querySelector('.journal-timeline-entry-title input');
    input.value = 'discard me';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(view.plugin.saveJournalTitle).not.toHaveBeenCalled();
    expect(view.contentEl.querySelector('.journal-timeline-entry-title input')).toBeNull();
    expect(document.activeElement).toBe(view.contentEl.querySelector('.journal-timeline-entry-title'));
  });

  it('refreshes matching results during edits and failed saves while preserving the draft card', async () => {
    const entries = [{ ...makeEntry(1), title: 'Alpha entry' }, { ...makeEntry(2), title: 'Second entry' }];
    const { view } = makeView(entries);
    view.plugin.saveJournalTitle = vi.fn().mockRejectedValue(new Error('disk full'));
    view.render();
    const card = view.contentEl.querySelector('article');
    card.querySelector('.journal-timeline-entry-title').click();
    const input = card.querySelector('input');
    input.value = 'Unsaved draft';
    input.setSelectionRange(2, 6, 'backward');
    entries.push(makeEntry(3));
    view.render();
    expect(view.contentEl.querySelectorAll('.journal-timeline-list article')).toHaveLength(3);
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([2, 6, 'backward']);
    expect(view.contentEl.querySelector('article')).toBe(card);
    const search = view.filterControls.query;
    search.value = 'second';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(view.contentEl.querySelector('.journal-timeline-count').textContent).toBe('1'));
    expect([...view.contentEl.querySelectorAll('.journal-timeline-list article')].map(el => el.dataset.path)).toEqual([entries[1].path]);
    expect(view.contentEl.querySelector('.journal-timeline-pending-edit article')).toBe(card);
    expect(view.contentEl.querySelector('.journal-timeline-pending-edit [role=status]')).not.toBeNull();
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([2, 6, 'backward']);
    expect(view.plugin.saveJournalTitle).not.toHaveBeenCalled();
    search.value = 'Entry';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(view.contentEl.querySelector('.journal-timeline-pending-edit')).toBeNull());
    expect([...view.contentEl.querySelectorAll('.journal-timeline-list article')].map(el => el.dataset.path))
      .toEqual(entries.map(entry => entry.path));
    expect(view.contentEl.querySelector('.journal-timeline-list article')).toBe(card);
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([2, 6, 'backward']);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await vi.waitFor(() => expect(card.querySelector('[role=alert]')).not.toBeNull());
    search.focus();
    search.value = 'no match';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(view.contentEl.querySelector('.journal-timeline-count').textContent).toBe('0'));
    expect(view.contentEl.querySelectorAll('.journal-timeline-list article')).toHaveLength(0);
    expect(view.contentEl.querySelector('.journal-timeline-empty')).not.toBeNull();
    expect(view.contentEl.querySelector('.journal-timeline-pending-edit article')).toBe(card);
    expect(document.activeElement).toBe(search);
    expect(input.value).toBe('Unsaved draft');
    input.focus();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(view.contentEl.querySelector('.journal-timeline-pending-edit')).toBeNull();
    expect(view.contentEl.querySelector('.journal-timeline-empty')).not.toBeNull();
  });

  it.each(['resolve', 'reject'])('does not steal search focus when a title save %ss', async (outcome) => {
    const { view } = makeView([{ ...makeEntry(1), title: 'Alpha entry' }, { ...makeEntry(2), title: 'Second entry' }]);
    let resolve, reject;
    view.plugin.saveJournalTitle = () => new Promise((yes, no) => { resolve = yes; reject = no; });
    view.render();
    view.contentEl.querySelector('.journal-timeline-entry-title').click();
    const input = view.contentEl.querySelector('.journal-timeline-entry-title input');
    input.value = 'Draft';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const search = view.filterControls.query;
    search.focus();
    search.value = 'second';
    search.setSelectionRange(1, 4);
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    if (outcome === 'resolve') resolve();
    else reject(new Error('disk full'));
    await vi.waitFor(() => expect(view.contentEl.querySelectorAll('.journal-timeline-list article')).toHaveLength(1));
    expect(document.activeElement).toBe(search);
    expect([search.selectionStart, search.selectionEnd]).toEqual([1, 4]);
    if (outcome === 'resolve') expect(view.contentEl.querySelector('.journal-timeline-pending-edit')).toBeNull();
    else expect(view.contentEl.querySelector('.journal-timeline-pending-edit input')).toBe(input);
  });

  it.each([
    ['tag', 'new-tag', { tags: ['new-tag'] }],
    ['location', 'name:paris', { location: { name: 'Paris' } }],
    ['sourceId', 'new-source', { sourceId: 'new-source' }],
  ])('refreshes deferred picker %s options on blur', (key, value, change) => {
    const entries = [makeEntry(1)];
    const { view } = makeView(entries);
    view.render();
    view.filterButton.click();
    view.contentEl.querySelector(`.f-quick-dimension[data-dimension="${key}"]`).click();
    const select = view.contentEl.querySelector('[data-picker-select]');
    select.focus();
    entries.push({ ...makeEntry(2), ...change });
    view.index.version = (view.index.version || 0) + 1;
    view.render();
    expect([...select.options].some(option => option.value === value)).toBe(false);
    view.filterControls.query.focus();
    expect([...select.options].some(option => option.value === value)).toBe(true);
    expect(document.activeElement).toBe(view.filterControls.query);
  });

  it('preserves the focused filter chip by key across index refreshes', () => {
    const { view } = makeView([makeEntry(1)]);
    view.filter = { query: 'Entry', tag: 'work' };
    view.render();
    view.filterButton.click();
    const chip = view.contentEl.querySelectorAll('.journal-filter-chip')[1];
    chip.focus();
    view.render();
    expect(document.activeElement).toBe(view.contentEl.querySelectorAll('.journal-filter-chip')[1]);
    expect(document.activeElement.textContent).toContain('#work');
  });

  it('keeps quick filter chips hidden until the filter button opens them', () => {
    const { view } = makeView([makeEntry(1)]);
    view.render();
    const root = view.contentEl;
    const strip = root.querySelector('.f-quick-strip');
    const moodTrigger = root.querySelector('.f-quick-dimension[data-dimension="moodScore"]');
    const tagTrigger = root.querySelector('.f-quick-dimension[data-dimension="tag"]');
    expect(strip.hidden).toBe(true);
    expect(root.querySelector('.f-picker').hidden).toBe(true);
    expect(view.filterMenuOpen).toBe(false);
    expect(view.filterButton.getAttribute('aria-expanded')).toBe('false');
    expect(root.querySelector('.journal-timeline-filter-menu')).toBeNull();

    view.filterButton.click();
    expect(view.filterMenuOpen).toBe(true);
    expect(strip.hidden).toBe(false);
    expect(view.filterButton.classList.contains('is-active')).toBe(true);
    expect(root.querySelector('.f-picker').hidden).toBe(true);

    moodTrigger.click();
    expect(view.filterMenuOpen).toBe(true);
    expect(root.querySelector('.f-picker').hidden).toBe(false);
    expect(moodTrigger.classList.contains('is-open')).toBe(true);
    expect(moodTrigger.getAttribute('aria-expanded')).toBe('true');

    tagTrigger.click();
    expect(root.querySelector('.f-picker').dataset.dimension).toBe('tag');
    expect(moodTrigger.classList.contains('is-open')).toBe(false);
    expect(tagTrigger.classList.contains('is-open')).toBe(true);

    view.filterButton.click();
    expect(view.filterMenuOpen).toBe(false);
    expect(strip.hidden).toBe(true);
    expect(root.querySelector('.f-picker').hidden).toBe(true);
    expect(view.activeFilterDimension).toBeNull();
    expect(tagTrigger.classList.contains('is-open')).toBe(false);
    expect(view.filterButton.classList.contains('is-active')).toBe(false);
    expect(view.filterButton.getAttribute('aria-expanded')).toBe('false');

    view.filterButton.click();
    expect(view.filterMenuOpen).toBe(true);
    expect(strip.hidden).toBe(false);
    expect(root.querySelector('.f-picker').hidden).toBe(true);
    view.onClose();
  });

  it('closes quick filters with Escape and badges active filters while collapsed', () => {
    const { view } = makeView([makeEntry(1)]);
    view.filter = { tag: '旅行' };
    view.render();
    const root = view.contentEl;
    const strip = root.querySelector('.f-quick-strip');
    expect(strip.hidden).toBe(true);
    expect(view.filterButton.dataset.count).toBe('1');

    view.filterButton.click();
    root.querySelector('.f-quick-dimension[data-dimension="tag"], .journal-filter-chip[data-filter-key="tag"]').click();
    expect(view.activeFilterDimension).toBe('tag');
    root.querySelector('.f-picker').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(view.filterMenuOpen).toBe(true);
    expect(strip.hidden).toBe(false);
    expect(root.querySelector('.f-picker').hidden).toBe(true);

    view.filterButton.click();
    strip.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(view.filterMenuOpen).toBe(false);
    expect(strip.hidden).toBe(true);
    expect(document.activeElement).toBe(view.filterButton);

    view.filterButton.click();
    const search = view.filterControls.query;
    search.focus();
    search.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(view.filterMenuOpen).toBe(false);
    expect(strip.hidden).toBe(true);
    expect(document.activeElement).toBe(view.filterButton);
    view.onClose();
  });

  it('opens the dimension from the selected chip body and removes it only via its close button', () => {
    const { view } = makeView([makeEntry(1)]);
    view.filter = { moodScore: 2, tag: '旅行' };
    view.render();
    view.filterButton.click();
    const root = view.contentEl;
    const moodChip = root.querySelector('.journal-filter-chip[data-filter-key="moodScore"]');
    const tagChip = root.querySelector('.journal-filter-chip[data-filter-key="tag"]');
    expect(root.querySelector('.f-quick-dimension[data-dimension="moodScore"]').hidden).toBe(true);

    moodChip.click();
    expect(view.filter.moodScore).toBe(2);
    expect(view.activeFilterDimension).toBe('moodScore');
    expect(root.querySelector('.f-picker').dataset.dimension).toBe('moodScore');
    expect(root.querySelectorAll('.f-quick-chip.is-open')).toHaveLength(1);
    expect(root.querySelector('.f-quick-chip.is-open')).toBe(moodChip);

    tagChip.click();
    expect(view.activeFilterDimension).toBe('tag');
    expect(root.querySelectorAll('.f-quick-chip.is-open')).toHaveLength(1);
    expect(root.querySelector('.f-quick-chip.is-open')).toBe(tagChip);

    root.querySelector('.journal-filter-chip[data-filter-key="tag"] .f-chip-x').click();
    expect(view.filter.tag).toBeUndefined();
    expect(view.filter.moodScore).toBe(2);
    expect(root.querySelector('.journal-filter-chip[data-filter-key="tag"]')).toBeNull();

    root.querySelector('.journal-filter-chip[data-filter-key="moodScore"] .f-chip-x').click();
    expect(view.filter.moodScore).toBeUndefined();
    expect(root.querySelectorAll('.f-quick-chip.is-open')).toHaveLength(1);
    expect(root.querySelector('.f-quick-dimension[data-dimension="moodScore"]').hidden).toBe(false);
    expect(root.querySelector('.f-quick-dimension[data-dimension="tag"]').hidden).toBe(false);
    expect(root.querySelector('.f-quick-chip.is-open')).toBe(root.querySelector('.f-quick-dimension[data-dimension="tag"]'));
    view.onClose();
  });

  it('toggles favorites from its quick chip without opening a picker', () => {
    const entries = [{ ...makeEntry(1), favorite: true }, { ...makeEntry(2), favorite: false }];
    const { view } = makeView(entries);
    view.render();
    view.filterButton.click();
    const chip = view.contentEl.querySelector('.f-quick-dimension[data-dimension="favoriteOnly"]');
    chip.click();
    expect(view.filter.favoriteOnly).toBe(true);
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(chip.classList.contains('is-on')).toBe(true);
    expect(view.activeFilterDimension).toBeNull();
    expect(view.contentEl.querySelectorAll('.journal-filter-chip')).toHaveLength(0);
    expect(view.filterButton.dataset.count).toBe('1');

    chip.click();
    expect(view.filter.favoriteOnly).toBeUndefined();
    expect('favoriteOnly' in view.filter).toBe(false);
    expect(chip.getAttribute('aria-pressed')).toBe('false');
    expect(view.contentEl.querySelectorAll('.journal-filter-chip')).toHaveLength(0);
    view.onClose();
  });

  it('selects mood via color pills, clears only that dimension, and toggles off on repeat tap', () => {
    const { view } = makeView([makeEntry(1)]);
    view.filter = { tag: 'work' };
    view.render();
    view.filterButton.click();
    view.contentEl.querySelector('.f-quick-dimension[data-dimension="moodScore"]').click();
    const picker = view.contentEl.querySelector('.f-picker');
    expect(picker.querySelectorAll('.f-mood-pill.is-selected')).toHaveLength(0);

    picker.querySelector('.f-mood-pill[data-mood-value="2"]').click();
    expect(view.filter.moodScore).toBe(2);
    expect(view.filter.tag).toBe('work');
    expect(picker.querySelector('.f-mood-pill[data-mood-value="2"]').getAttribute('aria-pressed')).toBe('true');
    expect(view.contentEl.querySelector('.journal-filter-chip[data-filter-key="moodScore"]').textContent).toContain('Very good');
    expect(view.contentEl.querySelector('.f-quick-dimension[data-dimension="moodScore"]').hidden).toBe(true);
    expect(view.contentEl.querySelector('.journal-filter-chip[data-filter-key="moodScore"]').classList.contains('is-open')).toBe(true);

    picker.querySelector('.f-clear-dimension-btn').click();
    expect(view.filter.moodScore).toBeUndefined();
    expect(view.filter.tag).toBe('work');
    expect(view.contentEl.querySelector('.journal-filter-chip[data-filter-key="moodScore"]')).toBeNull();
    expect(view.contentEl.querySelector('.journal-filter-chip[data-filter-key="tag"]')).not.toBeNull();

    picker.querySelector('.f-mood-pill[data-mood-value="-2"]').click();
    expect(view.filter.moodScore).toBe(-2);
    picker.querySelector('.f-mood-pill[data-mood-value="-2"]').click();
    expect(view.filter.moodScore).toBeUndefined();
    view.onClose();
  });

  it('updates date and select filters from picker controls and syncs summary without losing draft input', async () => {
    const entries = [
      { ...makeEntry(1), date: '2026-07-05', tags: ['work'] },
      { ...makeEntry(2), date: '2026-07-20', tags: ['work'] },
    ];
    const { view } = makeView(entries);
    view.render();
    const strip = view.contentEl.querySelector('.f-quick-strip');
    view.filterButton.click();
    view.contentEl.querySelector('.f-quick-dimension[data-dimension="dateRange"]').click();
    const pickerFrom = view.contentEl.querySelector('[data-picker-from]');
    pickerFrom.value = '2026-07-10';
    pickerFrom.dispatchEvent(new window.Event('change', { bubbles: true }));
    expect(view.filter.from).toBe('2026-07-10');
    expect(view.contentEl.querySelectorAll('.journal-filter-chip')).toHaveLength(1);

    view.contentEl.querySelector('.f-quick-dimension[data-dimension="tag"]').click();
    const pickerTag = view.contentEl.querySelector('[data-picker-select="tag"]');
    pickerTag.value = 'work';
    pickerTag.dispatchEvent(new window.Event('change', { bubbles: true }));
    expect(view.filter.tag).toBe('work');
    expect(view.contentEl.querySelectorAll('.journal-filter-chip')).toHaveLength(2);
    expect(view.contentEl.querySelector('.f-picker-summary-text').textContent).toContain('2');

    const search = view.filterControls.query;
    search.focus();
    search.value = 'uncommitted draft';
    view.render();
    expect(view.filterQuickStrip).toBe(strip);
    expect(view.filterControls.query).toBe(search);
    expect(search.value).toBe('uncommitted draft');
    expect(strip.hidden).toBe(false);
    expect(document.activeElement).toBe(search);
    view.onClose();
  });

  it('removes the legacy full filter form and all-filters jump, and media filters still apply from quick picker', () => {
    const { view } = makeView([makeEntry(1), { ...makeEntry(2), media: [createMediaAttachment('a.jpg')] }]);
    view.render();
    const root = view.contentEl;
    expect(root.querySelector('.journal-timeline-filter-menu')).toBeNull();
    expect(root.querySelector('.f-open-all-btn')).toBeNull();

    view.filterButton.click();
    root.querySelector('.f-quick-dimension[data-dimension="media"]').click();
    const select = root.querySelector('[data-picker-select="media"]');
    select.value = 'image';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    expect(view.filter.media).toBe('image');
    expect(root.querySelector('.f-quick-dimension[data-dimension="media"]').hidden).toBe(true);
    expect(root.querySelector('.journal-filter-chip[data-filter-key="media"]')).not.toBeNull();
    expect(root.querySelector('.f-open-all-btn')).toBeNull();
    view.onClose();
  });

  it.each(['resolve', 'reject'])('restores editor focus after disabled input falls to BODY and save %ss', async (outcome) => {
    const { view } = makeView([makeEntry(1)]);
    let resolve, reject;
    view.plugin.saveJournalTitle = () => new Promise((yes, no) => { resolve = yes; reject = no; });
    view.render();
    view.contentEl.querySelector('.journal-timeline-entry-title').click();
    const input = view.contentEl.querySelector('.journal-timeline-entry-title input');
    input.value = 'Draft';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    // JSDOM does not blur a disabled input as Chromium does.
    document.body.tabIndex = -1;
    document.body.focus();
    document.body.removeAttribute('tabindex');
    expect(document.activeElement).toBe(document.body);
    if (outcome === 'resolve') resolve();
    else reject(new Error('disk full'));
    await Promise.resolve();
    expect(document.activeElement).toBe(outcome === 'reject'
      ? input : view.contentEl.querySelector('.journal-timeline-entry-title'));
  });

  it('reuses the card nodes of an unchanged list instead of rebuilding them', () => {
    const { view } = makeView([makeEntry(1), makeEntry(2), makeEntry(3)]);
    view.render();
    const list = view.contentEl.querySelector('.journal-timeline-list');
    const before = [...list.querySelectorAll('.journal-timeline-entry')];
    expect(before).toHaveLength(3);

    // A re-render with the same entries must keep the same nodes: that is what
    // lets a loaded thumbnail and its observers survive an index event.
    view.renderList(list);
    const after = [...list.querySelectorAll('.journal-timeline-entry')];
    expect(after).toEqual(before);
    for (let index = 0; index < before.length; index++) expect(after[index]).toBe(before[index]);
  });

  it('rebuilds a card whose rendered fields changed', () => {
    const entries = [makeEntry(1), makeEntry(2)];
    const { view } = makeView(entries);
    view.render();
    const list = view.contentEl.querySelector('.journal-timeline-list');
    const first = list.querySelector('.journal-timeline-entry');
    const second = list.querySelectorAll('.journal-timeline-entry')[1];

    // The index stub closes over this array, so an edit lands as a replacement.
    entries[0] = { ...entries[0], title: 'Changed' };
    view.renderList(list);

    const cards = list.querySelectorAll('.journal-timeline-entry');
    expect(cards[0]).not.toBe(first);
    expect(cards[0].querySelector('.journal-timeline-entry-title').textContent).toBe('Changed');
    // The untouched neighbour keeps its node.
    expect(cards[1]).toBe(second);
  });

  it('keeps a retained editing card thumbnail loadable after a results refresh', async () => {
    let callback;
    globalThis.IntersectionObserver = class {
      constructor(value) { callback = value; }
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    const entry = { ...makeEntry(1), attachments: ['cover.jpg'] };
    const { view } = makeView([entry]);
    view.plugin.mediaService.loadFirstCover.mockResolvedValue({ url: 'cover.jpg' });
    view.render();
    view.contentEl.querySelector('.journal-timeline-entry-title').click();
    const thumbnail = view.contentEl.querySelector('.journal-timeline-thumbnail');
    view.render();
    callback([{ isIntersecting: true, target: thumbnail }]);
    await Promise.resolve();
    expect(thumbnail.querySelector('img').getAttribute('src')).toBe('cover.jpg');
  });

  it.each(['Enter', ' '])('routes %s once and keeps nested controls and title edits out of card activation', (key) => {
    const entries = [makeEntry(1), makeEntry(2)];
    const { view } = makeView(entries);
    view.openEntry = vi.fn();
    view.plugin.openMoodPicker = vi.fn();
    view.render();
    view.render();
    const card = view.contentEl.querySelector('article');
    const title = card.querySelector('h3');
    const button = card.createEl('button');
    const press = (node, value = key) => node.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }));
    expect(press(button)).toBe(true);
    press(button, 'm');
    button.dispatchEvent(pointerEvent('pointerdown'));
    expect(press(card)).toBe(false);
    press(card, 'm');
    const bubbled = vi.fn();
    view.contentEl.addEventListener('keydown', bubbled);
    entries[0] = { ...entries[0], title: 'Newer than the displayed title' };
    expect(press(title)).toBe(false);
    expect(bubbled).not.toHaveBeenCalled();
    expect(title.querySelector('input').value).toBe('Entry 1');
    title.dispatchEvent(pointerEvent('pointerdown'));
    expect(view.openEntry.mock.calls).toEqual([[entries[0].path]]);
    expect(view.plugin.openMoodPicker.mock.calls).toEqual([[entries[0].path]]);
  });

  it('captures the pressed card across unrelated presses, cancels stale taps and rebinds the pointer mode', () => {
    const entries = [makeEntry(1), makeEntry(2)];
    const { view } = makeView(entries);
    view.openEntry = vi.fn();
    view.plugin.capabilities.coarsePointer = true;
    view.render();
    const [a, b] = view.contentEl.querySelectorAll('article');
    const up = () => window.dispatchEvent(pointerEvent('pointerup'));
    a.dispatchEvent(pointerEvent('pointerdown'));
    b.querySelector('h3').dispatchEvent(pointerEvent('pointerdown', 0, 0, 2));
    up();
    const secondary = pointerEvent('pointerdown', 0, 0, 2, false);
    a.dispatchEvent(pointerEvent('pointerdown'));
    b.dispatchEvent(secondary);
    b.dispatchEvent(pointerEvent('pointerup'));
    expect(view.openEntry.mock.calls).toEqual([[entries[0].path], [entries[0].path]]);
    view.openEntry.mockClear();
    a.dispatchEvent(pointerEvent('pointerdown'));
    view.render();
    up();
    b.dispatchEvent(pointerEvent('pointerdown'));
    b.remove();
    up();
    expect(view.openEntry).not.toHaveBeenCalled();
    view.plugin.capabilities.coarsePointer = false;
    view.render();
    view.contentEl.querySelector('article').dispatchEvent(pointerEvent('pointerdown'));
    expect(view.openEntry).toHaveBeenCalledOnce();
    view.plugin.capabilities.coarsePointer = true;
    view.render();
    const card = view.contentEl.querySelector('article');
    card.dispatchEvent(pointerEvent('pointerdown'));
    view.onClose();
    up();
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(view.openEntry).toHaveBeenCalledOnce();
  });

  it('invalidates explicit titles, adjacent day groups, settings and delimiter-containing text', () => {
    const entries = [{ ...makeEntry(1), title: 'Freewrite' }, makeEntry(2)];
    const { view } = makeView(entries);
    const first = () => view.contentEl.querySelector('article');
    view.render();
    expect(first().querySelector('h3').classList.contains('is-placeholder')).toBe(true);
    entries[0] = { ...entries[0], explicitTitle: true };
    view.render();
    expect(first().querySelector('h3').textContent).toBe('Freewrite');
    entries[1] = { ...entries[1], date: entries[0].date };
    view.render();
    expect(first().classList.contains('has-same-day-next')).toBe(true);
    expect(first().nextElementSibling.querySelector('.journal-timeline-entry-day')).toBeNull();
    entries[0] = { ...entries[0], title: 'A\u0001B', excerpt: 'C' };
    view.render();
    entries[0] = { ...entries[0], title: 'A', excerpt: 'B\u0001C' };
    view.render();
    expect(first().querySelector('h3').textContent).toBe('A');
    view.plugin.settings.showTimelineTitles = false;
    view.render();
    expect(first().querySelector('h3')).toBeNull();
  });

  it('retries missing and failed thumbnails and refreshes loaded media after invalidation', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    try {
      const entries = [{ ...makeEntry(1), attachments: ['cover.jpg'] }];
      const { view } = makeView(entries);
      const loader = view.plugin.mediaService.loadFirstCover;
      loader.mockResolvedValueOnce(null).mockResolvedValue({ url: 'cover.jpg' });
      const img = () => view.contentEl.querySelector('article img');
      view.render();
      await Promise.resolve();
      expect(img()).toBeNull();
      view.render();
      await Promise.resolve();
      expect(loader).toHaveBeenCalledTimes(2);
      img().dispatchEvent(new window.Event('error'));
      view.render();
      await Promise.resolve();
      expect(loader).toHaveBeenCalledTimes(3);
      img().dispatchEvent(new window.Event('load'));
      const loaded = img();
      view.render();
      expect(img()).toBe(loaded);
      loader.mockResolvedValue({ url: 'fresh.jpg' });
      view._onMediaChanged();
      await vi.waitFor(() => expect(img()?.getAttribute('src')).toBe('fresh.jpg'));
      view.onClose();
    } finally { vi.unstubAllGlobals(); }
  });

  it('rechecks only a loaded fallback, coalescing paints until the actual first candidate wins', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    try {
      const entries = [1, 2, 3, 4].map(makeEntry);
      const [fallback, explicit, single] = entries;
      fallback.media = ['front.png', 'backup.jpg'].map(link => createMediaAttachment(link, fallback.path));
      explicit.cover = '![[Photo%20A.heic|200]]';
      explicit.media = [createMediaAttachment('second.png', explicit.path)];
      single.media = [createMediaAttachment('single.jpg', single.path)];
      const { view } = makeView(entries);
      const loader = view.plugin.mediaService.loadFirstCover;
      const backup = { url: 'backup.jpg', attachment: fallback.media[1] };
      loader.mockResolvedValueOnce(backup).mockImplementation(async (links, cover) => {
        const attachment = cover || links[0];
        return { url: 'preview.jpg', attachment: { ...attachment } };
      });
      view.render();
      await Promise.resolve();
      const cards = [...view.contentEl.querySelectorAll('article')];
      const images = cards.map(card => card.querySelector('img'));
      images.forEach(img => img?.dispatchEvent(new window.Event('load')));
      expect(loader).toHaveBeenCalledTimes(3);
      expect(loader.mock.calls[1][0].map(item => item.normalizedLink)).toEqual(['second.png', 'Photo A.heic']);
      expect(loader.mock.calls[1][1].normalizedLink).toBe('Photo A.heic');
      loader.mockResolvedValueOnce(backup);
      view.render();
      await Promise.resolve();
      expect(loader).toHaveBeenCalledTimes(4);
      expect(cards.map(card => card.querySelector('img'))).toEqual(images);
      let release;
      loader.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
      view.render();
      view.render();
      expect(loader).toHaveBeenCalledTimes(5);
      expect(cards[0].querySelector('img')).toBe(images[0]);
      release({ url: 'front.png', attachment: { ...fallback.media[0] } });
      await Promise.resolve();
      const preferred = cards[0].querySelector('img');
      preferred.dispatchEvent(new window.Event('load'));
      images[0].dispatchEvent(new window.Event('error'));
      view.render();
      expect(preferred.getAttribute('src')).toBe('front.png');
      expect(loader).toHaveBeenCalledTimes(5);
      cards.forEach((card, i) => {
        expect(view.contentEl.querySelectorAll('article')[i]).toBe(card);
        expect(card.querySelector('img')).toBe(i ? images[i] : preferred);
      });
    } finally { vi.unstubAllGlobals(); }
  });

  it('ignores a late fallback recheck after media invalidation and retries a failed draft image', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    try {
      const entry = { ...makeEntry(1), attachments: ['first.jpg', 'other.jpg'] };
      const { view } = makeView([entry]);
      view.plugin.mediaService = undefined;
      let release;
      const loader = view.plugin.thumbnailService.loadFirst
        .mockResolvedValueOnce({ url: 'other.jpg', index: 1 })
        .mockImplementationOnce(() => new Promise(resolve => { release = resolve; }))
        .mockResolvedValue({ url: 'fresh.jpg', index: 0 });
      const image = () => view.contentEl.querySelector('article img');
      view.render();
      await Promise.resolve();
      image().dispatchEvent(new window.Event('load'));
      view.contentEl.querySelector('article h3').click();
      const input = view.titleEdit.input;
      input.value = 'Draft';
      view.render();
      view.render();
      expect(loader).toHaveBeenCalledTimes(2);
      view._onMediaChanged();
      view.render();
      await Promise.resolve();
      image().dispatchEvent(new window.Event('error'));
      expect(image()).toBeNull();
      view.render();
      await Promise.resolve();
      const fresh = image();
      fresh.dispatchEvent(new window.Event('load'));
      release({ url: 'obsolete.jpg', index: 0 });
      await Promise.resolve();
      view.render();
      expect(loader).toHaveBeenCalledTimes(4);
      expect(image()).toBe(fresh);
      expect(fresh.getAttribute('src')).toBe('fresh.jpg');
      expect(document.activeElement).toBe(input);
      expect(input.value).toBe('Draft');
    } finally { vi.unstubAllGlobals(); }
  });

  it('updates only draft media when explicit priority, order, source or presence changes', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    try {
      const entries = [makeEntry(1)];
      const { view } = makeView(entries);
      const loader = view.plugin.mediaService.loadFirstCover.mockImplementation(async (links, cover) => {
        const attachment = cover || links[0];
        return { url: attachment.sourcePath + '/' + attachment.normalizedLink, attachment };
      });
      view.render();
      const card = view.contentEl.querySelector('article');
      card.querySelector('h3').click();
      const input = view.titleEdit.input;
      input.value = 'Draft text';
      input.setSelectionRange(2, 5);
      const image = () => card.querySelector('img');
      const change = async (names, cover = undefined, owner = 'one.md') => {
        entries[0] = { ...entries[0], cover, media: names.map(name => createMediaAttachment(name, owner)) };
        view.render();
        await Promise.resolve();
        expect(document.activeElement).toBe(input);
        expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(['Draft text', 2, 5]);
        expect(view.contentEl.querySelector('article')).toBe(card);
        return image();
      };
      expect(image()).toBeNull();
      const names = ['a.jpg', 'b.jpg'];
      const first = await change(names);
      expect(first.getAttribute('src')).toBe('one.md/a.jpg');
      first.dispatchEvent(new window.Event('load'));
      entries[0] = { ...entries[0], title: 'Another title' };
      expect(await change(names)).toBe(first);
      expect(loader).toHaveBeenCalledOnce();
      const explicit = await change(names, 'b.jpg');
      expect(explicit.getAttribute('src')).toBe(entries[0].path + '/b.jpg');
      const originalOrder = await change(names);
      expect(originalOrder.getAttribute('src')).toBe('one.md/a.jpg');
      const reverse = await change(['b.jpg', 'a.jpg']);
      expect(reverse.getAttribute('src')).toBe('one.md/b.jpg');
      const relocated = await change(['b.jpg', 'a.jpg'], undefined, 'two.md');
      expect(relocated.getAttribute('src')).toBe('two.md/b.jpg');
      reverse.dispatchEvent(new window.Event('load'));
      reverse.dispatchEvent(new window.Event('error'));
      expect(image()).toBe(relocated);
      expect(relocated.parentElement.classList.contains('is-loaded')).toBe(false);
      expect(await change([])).toBeNull();
      relocated.dispatchEvent(new window.Event('error'));
      expect(card.classList.contains('has-thumbnail')).toBe(false);
      expect(card.querySelector('.journal-timeline-thumbnail-count')).toBeNull();
      expect((await change(['c.jpg'])).getAttribute('src')).toBe('one.md/c.jpg');
      expect(loader).toHaveBeenCalledTimes(6);
    } finally { vi.unstubAllGlobals(); }
  });

  it('drops a draft visibility callback when the index has published a new cover before paint', async () => {
    let observe;
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback) { observe = target => callback([{ isIntersecting: true, target }]); }
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    try {
      const entries = [{ ...makeEntry(1), cover: 'old.jpg' }];
      const { view } = makeView(entries);
      const loader = view.plugin.mediaService.loadFirstCover.mockResolvedValue({ url: 'new.jpg' });
      view.render();
      const card = view.contentEl.querySelector('article');
      card.querySelector('h3').click();
      const old = card.querySelector('.journal-timeline-thumbnail');
      const notifyOld = observe;
      entries[0] = { ...entries[0], cover: 'new.jpg' };
      notifyOld(old);
      view.render();
      notifyOld(old);
      expect(loader).not.toHaveBeenCalled();
      observe(card.querySelector('.journal-timeline-thumbnail'));
      await Promise.resolve();
      expect(loader).toHaveBeenCalledOnce();
      expect(loader.mock.calls[0][1].normalizedLink).toBe('new.jpg');
      expect(card.querySelector('img').getAttribute('src')).toBe('new.jpg');
    } finally { vi.unstubAllGlobals(); }
  });

  it('preserves the draft, selection and exact order at every position across the page boundary', () => {
    const entries = Array.from({ length: 54 }, (_, index) => makeEntry(index));
    const { view } = makeView(entries);
    view.render();
    const draft = entries[10];
    view.contentEl.querySelectorAll('article')[10].querySelector('h3').click();
    const input = view.titleEdit.input;
    input.value = 'Draft';
    input.setSelectionRange(1, 3);
    for (const position of [0, 28, 53, 1]) {
      entries.splice(entries.indexOf(draft), 1);
      entries.reverse();
      entries.splice(position, 0, draft);
      view.render();
      expect([...view.contentEl.querySelectorAll('article')].map(card => card.dataset.path))
        .toEqual(entries.slice(0, view.visibleEntryLimit).map(entry => entry.path));
      expect(document.activeElement).toBe(input);
      expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(['Draft', 1, 3]);
    }
  });

  it('keeps the displayed media source current when only the owner changes, ignoring late covers and decode errors', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    try {
      const media = { link: 'photo.jpg', normalizedLink: 'photo.jpg', kind: 'image', sourcePath: 'a.md' };
      const entries = [{ ...makeEntry(1), media: [media] }];
      const { view } = makeView(entries);
      let resolve;
      const loader = view.plugin.mediaService.loadFirstCover;
      loader.mockImplementationOnce(() => new Promise(done => { resolve = done; }))
        .mockImplementation(async links => ({ url: links[0].sourcePath + '.jpg' }));
      const image = () => view.contentEl.querySelector('article img');
      view.render();
      const pending = image();
      view.render();
      await Promise.resolve();
      const decoding = image();
      expect(decoding).not.toBe(pending);
      view.render();
      await Promise.resolve();
      expect(image()).not.toBe(decoding);
      image().dispatchEvent(new window.Event('load'));
      entries[0] = { ...entries[0], media: [{ ...media, sourcePath: 'b.md' }] };
      view.render();
      await Promise.resolve();
      resolve({ url: 'obsolete.jpg' });
      await Promise.resolve();
      decoding.dispatchEvent(new window.Event('error'));
      expect(pending.hasAttribute('src')).toBe(false);
      expect(image().getAttribute('src')).toBe('b.md.jpg');
      expect(loader).toHaveBeenCalledTimes(4);
    } finally { vi.unstubAllGlobals(); }
  });

  it('stops title clicks and cancels pending gestures on blur, pointercancel and a loading repaint', () => {
    const { view } = makeView([makeEntry(1)]);
    view.plugin.capabilities.coarsePointer = true;
    view.openEntry = vi.fn();
    view.render();
    const card = view.contentEl.querySelector('article');
    const bubbled = vi.fn();
    view.contentEl.addEventListener('click', bubbled);
    const title = card.querySelector('h3');
    title.click();
    // A second click on the editing heading (outside its input) is still owned by the title.
    title.click();
    expect(bubbled).not.toHaveBeenCalled();
    title.querySelector('input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    for (const type of ['blur', 'pointercancel', 'loading']) {
      view.contentEl.querySelector('article').dispatchEvent(pointerEvent('pointerdown'));
      if (type === 'loading') {
        view.index.isReady = false;
        view.render();
      } else window.dispatchEvent(pointerEvent(type));
      window.dispatchEvent(pointerEvent('pointerup'));
    }
    expect(view.openEntry).not.toHaveBeenCalled();
  });

  it.each([false, true])('keeps a filtered failed draft interactive without claiming its controls (coarse=%s)', async coarsePointer => {
    const entry = makeEntry(1);
    const { view } = makeView([entry, { ...makeEntry(2), title: 'Other' }]);
    view.plugin.capabilities.coarsePointer = coarsePointer;
    view.openEntry = vi.fn();
    view.plugin.openMoodPicker = vi.fn();
    view.plugin.saveJournalTitle = vi.fn().mockRejectedValue(new Error('disk full'));
    const press = (node, key) => node.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    const down = node => node.dispatchEvent(pointerEvent('pointerdown'));
    const up = () => window.dispatchEvent(pointerEvent('pointerup'));
    view.render();
    const card = view.contentEl.querySelector('article');
    card.querySelector('h3').click();
    const input = card.querySelector('input');
    input.value = 'Pending text';
    press(input, 'Enter');
    await Promise.resolve();
    const error = card.querySelector('[role=alert]');
    expect(error.textContent).toContain('disk full');
    input.setSelectionRange(2, 7);
    view.filter.query = 'Other';
    view.render();
    const pending = view.contentEl.querySelector('.journal-timeline-pending-edit');
    expect(pending.querySelector('article')).toBe(card);
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([2, 7]);
    const [retry, cancel] = card.querySelectorAll('button');
    for (const control of [input, retry, cancel]) {
      expect(press(control, ' ')).toBe(true);
      press(control, 'm');
      if (control !== input) expect(press(control, 'Enter')).toBe(true);
      down(control);
      up();
    }
    const impostor = pending.createEl('article', { cls: 'journal-timeline-entry', attr: { 'data-path': 'unrelated.md' } });
    press(impostor, 'Enter');
    down(impostor);
    up();
    expect(view.openEntry).not.toHaveBeenCalled();
    expect(view.plugin.openMoodPicker).not.toHaveBeenCalled();
    card.focus();
    view.filter.query = 'nothing matches';
    view.render();
    expect(document.activeElement).toBe(card);
    press(card, 'M');
    press(card, 'Enter');
    press(card, ' ');
    const body = card.querySelector('.journal-timeline-excerpt');
    down(body);
    expect.soft(view.openEntry).toHaveBeenCalledTimes(coarsePointer ? 2 : 3);
    up();
    expect.soft(view.plugin.openMoodPicker.mock.calls).toEqual([[entry.path]]);
    expect(view.openEntry.mock.calls).toEqual([[entry.path], [entry.path], [entry.path]]);
    expect(card.querySelector('[role=alert]')).toBe(error);
    expect(input.value).toBe('Pending text');
    expect(view.plugin.saveJournalTitle).toHaveBeenCalledOnce();
    if (coarsePointer) down(body);
    view.filter.query = '';
    view.render();
    up();
    expect(view.openEntry).toHaveBeenCalledTimes(3);
    expect(document.activeElement).toBe(card);
    expect(pending.isConnected).toBe(false);
    view.render();
    press(card, 'Enter');
    expect(view.openEntry).toHaveBeenCalledTimes(4);
    view.filter.query = 'nothing matches';
    view.render();
    retry.click();
    await Promise.resolve();
    expect(view.plugin.saveJournalTitle).toHaveBeenCalledTimes(2);
    expect(card.querySelector('[role=alert]').textContent).toContain('disk full');
    card.querySelectorAll('button')[1].click();
    expect(view.contentEl.querySelector('.journal-timeline-pending-edit')).toBeNull();
    expect(view.openEntry).toHaveBeenCalledTimes(4);
    view.filter.query = '';
    view.render();
    view.contentEl.querySelector('article h3').click();
    const closingCard = view.titleEdit.card;
    view.filter.query = 'nothing matches';
    view.render();
    if (coarsePointer) down(closingCard);
    view.onClose();
    up();
    press(closingCard, 'M');
    press(closingCard, 'Enter');
    down(closingCard);
    up();
    expect(view.openEntry).toHaveBeenCalledTimes(4);
    expect(view.plugin.openMoodPicker).toHaveBeenCalledOnce();
  });
});

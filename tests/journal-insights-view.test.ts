// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile, type App, type WorkspaceLeaf } from 'obsidian';
import { annualMarkdown, buildAnnualReview } from '../src/annual-review';
import type DaylinePlugin from '../src/plugin';
import type { JournalEntry, JournalFilter, MoodRecord } from '../src/types';
import * as reports from '../src/mood-reports';
import * as stats from '../src/journal-stats';
import * as insights from '../src/journal-insights';
import { JournalInsightsView } from '../src/journal-insights-view';
import { JournalInsightsPage, JOURNAL_INSIGHTS_VIEW } from '../src/journal-insights-page';
import { filterJournalEntries } from '../src/journal-timeline-filters';
import { JournalTimelineView } from '../src/journal-timeline-view';

vi.mock('obsidian', () => ({
  ItemView: class {
    containerEl = document.body.createDiv();
    contentEl = this.containerEl.createDiv();
  },
  Notice: class {},
  TFile: class {},
  setIcon: vi.fn(),
}));

// Extend the shared HTML shim for Obsidian's SVG helper in these tests only.
beforeAll(() => {
  const createSvgShim = function (this: Node, _tag: keyof SVGElementTagNameMap, options: unknown = {}, callback?: (el: SVGElement) => void): SVGElement {
    const node = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg"><${String(_tag)}/></svg>`, 'image/svg+xml')
      .documentElement.firstElementChild as unknown as SVGElement;
    const info = typeof options === 'string' ? { cls: options } : (options || {}) as { cls?: string | string[]; attr?: Record<string, string | number | boolean | null> };
    const { cls, attr } = info;
    if (cls) node.setAttribute('class', Array.isArray(cls) ? cls.join(' ') : cls);
    for (const [key, value] of Object.entries(attr ?? {})) {
      if (value !== null) node.setAttribute(key, String(value));
    }
    this.appendChild(node);
    callback?.(node);
    return node;
  } as unknown as typeof Node.prototype.createSvg;
  Node.prototype.createSvg = createSvgShim;
});

afterAll(() => {
  Reflect.deleteProperty(Node.prototype, 'createSvg');
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function entry(date: string, title: string, score?: MoodRecord['score'], ...labels: string[]): JournalEntry {
  return {
    path: `Daily/${date}.md`, date, title, sourceType: 'daily', sourceId: 'daily', sourcePath: 'Daily',
    favorite: false, attachments: [], excerpt: '', frontmatter: {},
    mood: score === undefined ? undefined : { score, labels, recordedAt: date, updatedAt: date },
  };
}

function pluginFor(entries: JournalEntry[], coarsePointer = false): DaylinePlugin {
  return {
    settings: { displayLanguage: 'en', weatherTimezone: 'UTC' },
    capabilities: { isMobile: false, coarsePointer },
    openJournalInsights: vi.fn(),
    openTimelineWithFilter: vi.fn(),
    ensureJournalIndexReady: vi.fn(async () => undefined),
    journalIndex: {
      isReady: true,
      getEntries: () => entries,
      filter: (filter: JournalFilter) => filterJournalEntries(entries, filter),
      subscribe: vi.fn(() => () => undefined),
    },
  } as unknown as DaylinePlugin;
}

function timeline(entries: JournalEntry[]) {
  const plugin = pluginFor(entries);
  const view = new JournalTimelineView({} as WorkspaceLeaf, plugin);
  view.render();
  const root = view.contentEl;
  const switchMode = (mode: 'list' | 'gallery') => {
    root.querySelector<HTMLButtonElement>(`[data-mode="${mode}"]`)!.click();
    expect(root.querySelector('.dayline-timeline-modes [aria-pressed=true]')?.getAttribute('data-mode')).toBe(mode);
    expect(root.querySelector<HTMLElement>('.journal-timeline-list')!.hidden).toBe(mode !== 'list');
    expect(root.querySelector<HTMLElement>('.dayline-photo-gallery')!.hidden).toBe(mode !== 'gallery');
  };
  return { view, root, plugin, switchMode };
}

function panel(entries: JournalEntry[], touch = false) {
  const host = document.body.createDiv();
  const filter = vi.fn();
  const open = vi.fn();
  const view = new JournalInsightsView(host, pluginFor(entries, touch), filter, open);
  view.update(entries, {});
  return { view, host, filter, open };
}

describe('year in review', () => {
  it('opens the chosen memory, preserves the selected year and drops stale photos after a refresh', async () => {
    const image = { ...entry('2024-02-29', 'A walk'), attachments: ['walk.png'] };
    const entries = [entry('2026-01-01', 'Today'), image, entry('2024-03-01', 'March')];
    const plugin = pluginFor(entries);
    plugin.mediaService = { loadCover: vi.fn().mockResolvedValue({ url: 'walk.png' }) } as unknown as DaylinePlugin['mediaService'];
    const host = document.body.createDiv();
    const open = vi.fn();
    const view = new JournalInsightsView(host, plugin, vi.fn(), open);
    view.update(entries, {});
    host.querySelector<HTMLButtonElement>('[data-view="annualReview"]')!.click();
    host.querySelector<HTMLButtonElement>('[data-step="previous"]')!.click();
    expect(host.querySelector('[data-view="annualReview"]')?.getAttribute('aria-pressed')).toBe('true');
    host.querySelector<HTMLButtonElement>('[data-view="journalInsights"]')!.click();
    expect(host.querySelector('.dayline-insights-year')?.getAttribute('data-year')).toBe('2024');
    expect(host.querySelector('.dayline-review-memory')).toBeNull();
    host.querySelector<HTMLButtonElement>('[data-view="annualReview"]')!.click();
    expect(host.querySelector('.dayline-review-more')).toBeTruthy();
    expect(host.textContent).not.toContain('Create Markdown report');
    const cards = host.querySelectorAll<HTMLButtonElement>('.dayline-review-memory');
    expect(cards).toHaveLength(2);
    cards[0].click();
    expect(open).toHaveBeenCalledWith(image);
    view.update([entries[2]], {});
    await Promise.resolve();
    expect(host.querySelector('img')).toBeNull();
    expect(host.querySelector('.dayline-insights-year')?.getAttribute('data-year')).toBe('2024');
    view.update([], {});
    expect(host.querySelector('.dayline-review-more')).toBeNull();
    expect(host.querySelector('.dayline-insights-empty')).toBeTruthy();
    view.destroy();
  });

  it('switches the story and its link together when the preferred photo is missing', async () => {
    const broken = { ...entry('2026-01-20', 'Gone'), attachments: ['gone.jpg'], favorite: true };
    const lake = { ...entry('2026-01-02', 'Lake'), attachments: ['lake.jpg'], excerpt: 'Lake The water was still.' };
    const plugin = pluginFor([broken, lake]);
    const loadCover = vi.fn().mockResolvedValueOnce(null).mockResolvedValue({ url: 'lake.jpg' });
    plugin.mediaService = { loadCover } as unknown as DaylinePlugin['mediaService'];
    const open = vi.fn();
    const host = document.body.createDiv();
    const view = new JournalInsightsView(host, plugin, vi.fn(), open);
    view.setAnnualReview(true);
    view.update([broken, lake], {});
    const card = host.querySelector<HTMLButtonElement>('.dayline-review-memory')!;
    const image = card.querySelector('img')!;
    image.decode = vi.fn().mockResolvedValue(undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(image.hidden).toBe(false);
    expect(image.getAttribute('src')).toBe('lake.jpg');
    expect(card.querySelector('.dayline-review-month strong')?.textContent).toBe('January');
    expect(card.textContent).not.toContain('2026');
    expect(card.querySelector('.dayline-review-excerpt')?.textContent).toBe('The water was still.');
    card.click();
    expect(open).toHaveBeenCalledWith(lake);
    view.destroy();
  });

  it('refreshes localized month labels without losing the active review, year or filter', async () => {
    const plugin = pluginFor([entry('2024-02-29', 'Lake'), entry('2024-03-01', 'Hills')]);
    const page = new JournalInsightsPage({} as WorkspaceLeaf, plugin);
    await page.onOpen();
    page.setFilter({ query: 'Lake' }, true);
    page.contentEl.querySelector<HTMLButtonElement>('[data-step="previous"]')!.click();
    expect(page.contentEl.querySelector('.dayline-review-month strong')?.textContent).toBe('February');
    plugin.settings.displayLanguage = 'zh';
    page.refresh();
    expect(page.contentEl.querySelector('.dayline-review-month strong')?.textContent).toBe('2月');
    expect(page.contentEl.querySelectorAll('.dayline-review-memory')).toHaveLength(1);
    expect(page.contentEl.querySelector('.dayline-insights-year')?.getAttribute('data-year')).toBe('2024');
    await page.onClose();
  });

  it('uses the same scale across the year archive and counts multiple entries on one date', () => {
    const notes = [entry('2024-02-29', 'Leap day'), entry('2024-02-29', 'Evening'), entry('2023-12-10', 'Snow')];
    const { months, peak } = insights.buildYearArchive(notes, [2026, 2024, 2023]);
    expect([...months.keys()]).toEqual([2026, 2024, 2023]);
    expect(months.get(2026)).toEqual(Array(12).fill(0));
    expect(months.get(2024)?.[1]).toBe(2);
    expect(months.get(2023)?.[11]).toBe(1);
    expect(peak).toBe(2);
  });

  it('counts distinct dates, selects gallery favorites and resolves local embeds from their source', () => {
    const photo = { ...entry('2024-02-29', 'Walk', 1), favorite: true, attachments: ['../lake.jpg'] };
    const notes = [
      entry('2023-12-31', 'Previous year', -1),
      { ...entry('2024-02-29', 'Other', 0), path: 'Other.md', attachments: ['b.png'] },
      photo, entry('2024-03-01', 'March'),
    ];
    const settings = { displayLanguage: 'en' as const };
    const model = insights.buildJournalInsights(notes, 2024);
    const review = buildAnnualReview(model, notes, settings, 'Filtered results');
    expect(review.metrics.map(pair => pair[1])).toEqual([3, 2, 2, 1, 2]);
    expect(review.memories.map(m => m.entry.title)).toEqual(['Walk', 'March']);
    expect(review.moods).toHaveLength(2);
    const resolve = vi.fn().mockReturnValue({ path: 'lake.jpg' });
    const app = {
      vault: { getAbstractFileByPath: (path: string) => Object.assign(new TFile(), { path }) },
      metadataCache: { getFirstLinkpathDest: resolve },
      fileManager: { generateMarkdownLink: (file: TFile) => '[[' + file.path + ']]' },
    } as unknown as App;
    const report = annualMarkdown(app, review, settings);
    expect(resolve).toHaveBeenCalledWith('../lake.jpg', photo.path);
    expect(report).toContain('![[lake.jpg]]');
    expect(report).toContain('[[Daily/2024-02-29.md]]');
    expect(report).toContain('Filtered results');
    expect(report).not.toContain('2023');
  });
});

describe('journal insights in the timeline', () => {
  it('only projects the calendar and builds full mood reports while insights are visible', () => {
    const projection = vi.spyOn(insights, 'buildJournalInsights');
    const fullStats = vi.spyOn(stats, 'calculateJournalStats');
    const moodReports = vi.spyOn(reports, 'buildMoodReports');
    const { view, root, plugin, switchMode } = timeline([entry('2026-01-03', 'Lake', 1, 'grateful')]);
    switchMode('gallery');
    view.render();
    switchMode('list');
    for (const spy of [projection, fullStats, moodReports]) expect(spy).not.toHaveBeenCalled();
    root.querySelector<HTMLButtonElement>('.dayline-open-insights')!.click();
    expect(root.querySelector('.dayline-journal-insights')).toBeNull();
    expect(plugin.openJournalInsights).toHaveBeenCalledOnce();
    expect(projection).not.toHaveBeenCalled();

    const direct = panel([entry('2026-01-03', 'Lake', 1, 'grateful')]);
    expect(direct.host.querySelector('svg')).not.toBeNull();
    for (const spy of [projection, fullStats, moodReports]) {
      expect(spy).toHaveBeenCalled();
      spy.mockClear();
    }
    direct.view.destroy();
    view.render();
    for (const spy of [projection, fullStats, moodReports]) expect(spy).not.toHaveBeenCalled();
    view.onClose();
  });

  it('opens insights with pending search text while preserving the gallery and disclosure', () => {
    const { view, root, plugin, switchMode } = timeline([entry('2026-03-01', 'Lake', 0)]);
    view.filter = { moodScore: 0 };
    switchMode('gallery');
    const trigger = root.querySelector<HTMLButtonElement>('.dayline-open-insights')!;
    expect(trigger.closest('.dayline-timeline-modes, details')).toBeNull();
    expect(trigger.hasAttribute('aria-pressed')).toBe(false);
    expect(trigger.getAttribute('aria-label')).toBe('Open journal insights');
    const query = root.querySelector<HTMLInputElement>('input[type=search]')!;
    query.value = 'Lake';
    query.dispatchEvent(new Event('input'));
    trigger.click();
    expect(plugin.openJournalInsights).toHaveBeenCalledWith({ query: 'Lake', moodScore: 0 }, false);
    const review = root.querySelector<HTMLButtonElement>('.dayline-open-review')!;
    expect(review.closest('.dayline-timeline-modes, details')).toBeNull();
    review.click();
    expect(plugin.openJournalInsights).toHaveBeenLastCalledWith({ query: 'Lake', moodScore: 0 }, true);
    expect(view.viewMode).toBe('gallery');
    expect(root.querySelector('details')!.open).toBe(false);
    vi.advanceTimersByTime(200);
    expect(view.filter.query).toBe('Lake');
    view.onClose();
  });

  it('drills into a feeling within the filtered results', () => {
    const first = entry('2026-03-01', 'Lake walk', 1, 'grateful');
    const second = entry('2026-03-02', 'Lake reading', 0, 'focused');
    const all = [first, second, entry('2026-03-03', 'Town', 2, 'joyful'), entry('2025-03-01', 'Lake', 1, 'grateful')];
    const filtered = filterJournalEntries(all, { query: 'lake' });
    const { view, host, filter } = panel(filtered);
    view.update(filtered, { query: 'lake' });
    expect(host.textContent).toContain('Filtered results');
    expect(host.querySelector('[data-label="joyful"]')).toBeNull();
    expect(host.querySelector('[data-label="grateful"] strong')?.textContent).toBe('+1.0');
    host.querySelector<HTMLElement>('[data-label="grateful"] strong')!.click();
    expect(filter).toHaveBeenCalledWith(expect.objectContaining({ query: 'lake', moodLabel: 'grateful', from: '2026-01-01', to: '2026-12-31' }));
    view.destroy();
  });

  it('keeps narrower date bounds and treats a neutral score as an active filter', () => {
    const neutral = entry('2026-03-05', 'Still water', 0, 'calm');
    const { view, host, filter } = panel([
      neutral, entry('2026-03-02', 'Rain', -1, 'tired'), entry('2026-03-10', 'Late', 0),
    ]);
    view.update([neutral, entry('2026-03-02', 'Rain', -1, 'tired')], { from: '2026-03-02', to: '2026-03-05' });
    expect(host.querySelector('[data-score="0"]')?.textContent).toContain('50%');
    host.querySelector<HTMLButtonElement>('[data-score="0"]')!.click();
    expect(filter).toHaveBeenCalledWith({ from: '2026-03-02', to: '2026-03-05', moodScore: 0 });
    view.destroy();
  });

  it('delegates clicks to the host, follows the latest entry and releases its listeners when closed', () => {
    const entries = [entry('2026-03-15', 'First draft', 1, 'hopeful')];
    const { view, host, open } = panel(entries);
    const removed = vi.spyOn(host, 'removeEventListener');
    entries[0] = { ...entries[0], path: 'Daily/replaced.md', title: 'After a rename' };
    view.update(entries, {});
    const cell = host.querySelector<HTMLButtonElement>('[data-date="2026-03-15"]')!;
    // A clone has no directly bound listeners and must still activate its date.
    const clone = cell.cloneNode(true) as HTMLButtonElement;
    cell.replaceWith(clone);
    clone.createSpan().click();
    expect(open).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledWith(entries[0]);
    view.destroy();
    expect(host.childElementCount).toBe(0);
    expect(removed.mock.calls.some(([type]) => type === 'click')).toBe(true);
  });

  it('exposes day details on hover and focus, with one tab stop and keyboard navigation across months', () => {
    const first = entry('2026-02-28', '<b>Lake</b>', 0, 'calm');
    const next = entry('2026-03-01', 'Picnic');
    const listeners = vi.spyOn(EventTarget.prototype, 'addEventListener');
    const { host, view, open } = panel([first, next]);
    const cells = new Set(host.querySelectorAll('button[data-date]'));
    expect(listeners.mock.contexts.some(target => target instanceof Element && cells.has(target))).toBe(false);
    const day = (date: string) => host.querySelector<HTMLButtonElement>(`[data-date="${date}"]`)!;
    const tip = host.querySelector<HTMLElement>('[role=tooltip]')!;
    const start = day(first.date);
    expect(host.querySelectorAll('[data-date][tabindex="0"]')).toHaveLength(1);
    start.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(tip.hidden).toBe(false);
    expect(tip.textContent).toContain('Calm');
    expect(tip.textContent).toContain('(0)');
    expect(tip.textContent).toContain(first.title);
    expect(tip.querySelector('b')).toBeNull();
    start.dispatchEvent(new Event('pointerout', { bubbles: true }));
    expect(tip.hidden).toBe(true);
    start.focus();
    expect(tip.hidden).toBe(false);
    const press = (key: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    press('Enter');
    expect(open).toHaveBeenCalledWith(first);
    press('ArrowRight');
    expect(document.activeElement).toBe(day(next.date));
    expect(start.tabIndex).toBe(-1);
    expect(day(next.date).tabIndex).toBe(0);
    expect(tip.textContent).toContain('Written');
    press(' ');
    expect(open).toHaveBeenLastCalledWith(next);
    press('ArrowDown');
    expect(document.activeElement).toBe(day('2026-03-08'));
    press('Enter');
    expect(open).toHaveBeenCalledTimes(2);
    view.destroy();
  });

  it('aligns fixed-radius markers with the scaled plot at both score extremes', () => {
    const { host, view } = panel([entry('2026-01-01', 'Peak', 2), entry('2026-12-31', 'Low', -2)]);
    const markers = host.querySelectorAll('circle');
    expect(markers).toHaveLength(2);
    for (const [index, marker] of markers.entries()) {
      const viewport = marker.closest('svg')!;
      expect(viewport.hasAttribute('viewBox')).toBe(false);
      expect(marker.getAttribute('r')).toBe('3');
      const x = marker.getAttribute('cx')!;
      const y = marker.getAttribute('cy')!;
      expect(x.endsWith('%') && y.endsWith('%')).toBe(true);
      expect(parseFloat(x)).toBeCloseTo(index === 0 ? 4.167 : 95.833);
      expect(parseFloat(y)).toBeCloseTo(index === 0 ? 3.333 : 96.667);
    }
    view.destroy();
  });

  it('switches years and periods without filling missing moods with zero', () => {
    const { host, view } = panel([
      entry('2024-02-29', 'Leap day', 2), entry('2026-01-01', 'Tea', 1), entry('2026-03-01', 'Walk', -1),
    ]);
    const arrow = (direction: string) => host.querySelector<HTMLButtonElement>(`[data-step="${direction}"]`)!;
    expect(arrow('next').disabled).toBe(true);
    expect(arrow('previous').disabled).toBe(false);
    expect(host.querySelectorAll('[data-date]')).toHaveLength(365);
    const points = () => [...host.querySelectorAll('svg circle title')].map(item => item.textContent);
    expect(points()).toEqual([expect.stringContaining('2026-01'), expect.stringContaining('2026-03')]);
    const period = (name: string) => host.querySelector<HTMLButtonElement>(`[data-period="${name}"]`)!;
    period('week').click();
    expect(period('week').getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(period('week'));
    period('year').click();
    expect(points()).toEqual([expect.stringContaining('2024'), expect.stringContaining('2026')]);
    arrow('previous').click();
    expect(arrow('previous').disabled).toBe(true);
    expect(document.activeElement).toBe(host.querySelector('.dayline-insights-year'));
    expect(host.querySelectorAll('[data-date]')).toHaveLength(366);
    expect(host.querySelector('[data-date="2024-02-29"]')?.getAttribute('aria-label')).toContain('Leap day');
    period('month').click();
    expect(points()).toEqual([expect.stringContaining('2024-02')]);
    const ticks = host.querySelectorAll<HTMLElement>('.dayline-insights-ticks span');
    expect(ticks[0].textContent).toBe('Jan');
    const december = ticks[ticks.length - 1];
    expect(december.textContent).toBe('Dec');
    expect(parseFloat(december.style.getPropertyValue('--insight-tick'))).toBeCloseTo(100 * 11.5 / 12);
    view.destroy();
  });

  it('clears stale chart and label actions when a filter leaves no mood records', () => {
    const { host, view } = panel([entry('2026-03-11', 'Lunch', 2, 'joyful')]);
    const withoutMood = entry('2026-03-12', 'Dinner');
    view.update([withoutMood], { query: 'dinner' });
    expect(host.querySelector('[data-label], [data-score], svg')).toBeNull();
    expect(host.querySelector('[data-date="2026-03-12"]')?.getAttribute('aria-label')).toContain('Dinner');
    view.update([], { query: 'nothing' });
    expect(host.textContent).toContain('No entries this year');
    expect(host.querySelector('[data-date][aria-disabled="false"]')).toBeNull();
    view.destroy();
  });

  it('lets touch users drill into a month and return to it after opening a journal', () => {
    const note = entry('2026-02-03', 'Night market');
    const { host, view, open } = panel([note], true);
    host.querySelector<HTMLButtonElement>('[data-panel="calendar"]')!.click();
    const month = () => host.querySelector<HTMLButtonElement>('button[data-month="2"]')!;
    expect(host.querySelectorAll('button[data-month]')).toHaveLength(12);
    month().click();
    expect(host.querySelectorAll('button[data-date]')).toHaveLength(28);
    const day = host.querySelector<HTMLButtonElement>('button[data-date="2026-02-03"]')!;
    expect(document.activeElement).toBe(day);
    day.click();
    expect(open).toHaveBeenCalledWith(note);
    host.querySelector<HTMLButtonElement>('button[data-month=""]')!.click();
    expect(document.activeElement).toBe(month());
    view.destroy();
  });
});

describe('standalone journal insights page', () => {
  it('opens as its own workspace view, updates from the index, and cleans up on close', async () => {
    const entries = [entry('2026-03-15', 'First draft', 1, 'hopeful')];
    const plugin = pluginFor(entries);
    let notify: (() => void) | undefined;
    const unsubscribe = vi.fn();
    plugin.journalIndex.subscribe = vi.fn((listener: () => void) => {
      notify = listener;
      return unsubscribe;
    }) as never;
    const page = new JournalInsightsPage({} as WorkspaceLeaf, plugin);

    expect(page.getViewType()).toBe(JOURNAL_INSIGHTS_VIEW);
    await page.onOpen();
    await Promise.resolve();
    expect(page.containerEl.classList.contains('dayline-journal-insights-page')).toBe(true);
    expect(page.contentEl.querySelector('.dayline-journal-insights-page-panel')).not.toBeNull();
    expect(page.contentEl.querySelector('svg')).not.toBeNull();

    entries.push(entry('2026-03-16', 'Second draft', 2, 'joyful'));
    notify?.();
    expect(page.contentEl.querySelector('[data-label="joyful"]')).not.toBeNull();

    page.onClose();
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(page.containerEl.classList.contains('dayline-journal-insights-page')).toBe(false);
    expect(page.contentEl.querySelector<HTMLElement>('.dayline-journal-insights-page-panel')?.childElementCount).toBe(0);
  });
});

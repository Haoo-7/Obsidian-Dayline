// @ts-nocheck
import { ItemView, Menu, Notice, TFile, setIcon, type WorkspaceLeaf } from 'obsidian';
import type DaylinePlugin from './plugin';
import type { JournalIndex } from './journal-index';
import type { JournalEntry, JournalFilter, MediaAttachment } from './types';
import { JournalGalleryView } from './journal-gallery-view';
import { buildTimelineCardMenuSpec } from './context-menu-actions';
import { populateJournalMenu } from './journal-menu';
import { MOOD_LEVELS, getMoodColor } from './mood';
import { buildRecentMoodTrend, calculateJournalStreakSummary } from './journal-stats';
import { getTodayDate } from './date-utils';
import { feelingLabel, formatJournalDate, getDisplayLanguage, LOCALE_TAGS, moodLabel, resolveWeekStart, t } from './i18n';
import { isGenericJournalTitle } from './excerpt';
import { createMediaAttachment } from './media-links';
import { displayedTimelineTitle, shouldShowTimelineMoodTrend, shouldShowTimelineTitles, timelineDayGroups } from './journal-timeline-display';
import {
  buildJournalLocationOptions,
  buildJournalTagOptions,
  displayableJournalMedia,
  MISSING_LOCATION_FILTER,
} from './journal-timeline-filters';
import { isInteractiveTimelineTarget, shouldOpenTimelineEntryFromKey, shouldOpenTimelineEntryFromPointer } from './journal-timeline-interaction';
import { startJournalIndexLoad } from './journal-index';
import { getJournalOpenLeaf, getPreferredDaylineLeaf, renderMobileDaylineModeControls } from './dayline-mobile';
import { bindOpenOnPointer } from './touch-targets';
import { usesPhoneLayout } from './platform-capabilities';

export const JOURNAL_TIMELINE_VIEW = 'journal-timeline-view';
const TIMELINE_PAGE_SIZE = 50;
/** Keystrokes within this window replace the pending search render. */
const SEARCH_DEBOUNCE_MS = 150;

const timelineDatePartsFormatters = new Map();
const timelineEntryTimeFormatters = new Map();
const timelineMonthFormatters = new Map();

function isPreferredThumbnail(result, links, explicitCover) {
  // loadFirstCover tries the explicit cover first, even if it appears last
  // in links. Cached attachments need not have the same object identity.
  if (result?.attachment) {
    const first = explicitCover || links[0];
    return result.attachment.sourcePath === first.sourcePath
      && result.attachment.normalizedLink === first.normalizedLink;
  }
  // ThumbnailService.loadFirst uses list order and reports the chosen index.
  return result?.index === 0 || links.length === 1;
}

function localeForSettings(settings) {
  return LOCALE_TAGS[getDisplayLanguage(settings)] || 'en-US';
}

function cachedDateTimeFormatter(cache, locale, options) {
  let formatter = cache.get(locale);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options);
    cache.set(locale, formatter);
  }
  return formatter;
}

/** Whether a `<select>` already holds exactly this option list, in order. */
function optionsMatch(select: HTMLSelectElement, nextOptions: ReadonlyArray<{ value: string; label: string }>): boolean {
  if (select.options.length !== nextOptions.length) return false;
  for (let index = 0; index < nextOptions.length; index++) {
    const option = select.options[index];
    if (option.value !== nextOptions[index].value) return false;
    if (option.textContent !== nextOptions[index].label) return false;
  }
  return true;
}

function timelineDateParts(date, settings) {
  // A journal date is a calendar day, not an instant: build it at UTC noon and
  // format it in UTC so the weekday cannot drift with the host timezone. The
  // cached formatter would otherwise keep the zone it was constructed under.
  const value = new Date(`${date}T12:00:00Z`);
  const locale = localeForSettings(settings);
  const formatter = cachedDateTimeFormatter(timelineDatePartsFormatters, locale, {
    weekday: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  const parts = formatter.formatToParts(value);
  return {
    weekday: parts.find((part) => part.type === 'weekday')?.value || '',
    day: parts.find((part) => part.type === 'day')?.value || '',
  };
}

function timelineEntryTime(entry, settings) {
  const source = entry.modifiedAt || entry.createdAt;
  if (!source) return '';
  const value = new Date(source);
  if (!Number.isFinite(value.getTime())) return '';
  const locale = localeForSettings(settings);
  return cachedDateTimeFormatter(timelineEntryTimeFormatters, locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(value);
}

interface ThumbnailInputs {
  links: MediaAttachment[];
  validCover?: MediaAttachment;
  key: string;
}

export class JournalTimelineView extends ItemView {
  declare entryCards: WeakMap<HTMLElement, JournalEntry>;
  declare filterButton: HTMLButtonElement;
  declare visibleEntryLimit: number;
  declare renderToken: number;
  declare titleEdit: { path: string; card: HTMLElement; editor: HTMLElement; input: HTMLInputElement; moving?: boolean } | null;
  declare plugin: DaylinePlugin;
  declare index: JournalIndex;
  declare gallery: JournalGalleryView | null;
  declare viewMode: 'list' | 'gallery';
  declare filter: JournalFilter;
  declare mediaRevision: number;
  declare thumbnailObserver: IntersectionObserver | null;
  declare thumbnailLoaders: Map<HTMLElement, () => void>;
  declare thumbnailVisibilityChecks: Map<HTMLElement, (bounds: DOMRect) => void>;
  declare renderedCards: Map<string, { card: HTMLElement; fingerprint: string }>;
  declare delegatedRelease: ((() => void) & { cancel(): void; list: HTMLElement; pending?: HTMLElement; coarsePointer: boolean }) | null;

  constructor(leaf: WorkspaceLeaf, plugin: DaylinePlugin) {
    super(leaf);
    this.plugin = plugin;
    this.index = plugin.journalIndex;
    this.viewMode = 'list';
    this.filter = this._getMobileTimelineFilter();
    this.filterMenuOpen = false;
    this.renderToken = 0;
    this.closed = false;
    this.journalIndexError = null;
    this.thumbnailObserver = null;
    this.thumbnailLayoutObserver = null;
    this.thumbnailVisibilityChecks = new Map();
    this.failedThumbnails = new WeakSet();
    this.fallbackThumbnails = new WeakMap();
    this.thumbnailInputs = new WeakMap();
    this.entryCards = new WeakMap();
    this.mediaRevision = 0;
    this.renderedMediaRevision = 0;
    this.delegatedRelease = null;
    this.renderedCards = new Map();
    this.thumbnailVisibilityFrame = null;
    this.thumbnailVisibilityFrameIsRaf = false;
    this.thumbnailLoaders = new Map();
    this.thumbnailScrollTimer = null;
    this.mediaRefreshTimer = null;
    this.searchDebounceTimer = null;
    this.visibleEntryLimit = TIMELINE_PAGE_SIZE;
    this.renderScheduled = false;
    this.renderScheduleTimer = null;
    this.thumbnailScrollHandler = () => {
      // Scrolling keeps the original 50 ms throttle. Coalescing to a frame
      // instead measured every container on every frame of a continuous scroll,
      // which is more rect reads than the timer it replaced.
      this._scheduleThumbnailVisibilityPass(50);
    };
  }

  getViewType() { return JOURNAL_TIMELINE_VIEW; }
  getDisplayText() { return t(this.plugin.settings, 'timelineTitle'); }
  getIcon() { return 'list'; }

  _renderMobileModeControls(root) {
    if (!usesPhoneLayout(this.plugin.capabilities)) return;
    renderMobileDaylineModeControls(root, {
      activeMode: 'timeline',
      labels: {
        calendar: t(this.plugin.settings, 'calendarTitle'),
        timeline: t(this.plugin.settings, 'timelineTitle'),
      },
      groupLabel: t(this.plugin.settings, 'daylineViewGroupLabel'),
      onSelect: (mode) => mode === 'calendar'
        ? this.plugin.activateView()
        : this.plugin.activateTimeline(),
      setIcon,
    });
  }

  _getMobileTimelineFilter() {
    if (!usesPhoneLayout(this.plugin.capabilities)) return {};
    const filter = this.plugin._getMobileTimelineFilter?.();
    return filter && typeof filter === 'object' ? { ...filter } : {};
  }

  _persistMobileTimelineFilter() {
    if (usesPhoneLayout(this.plugin.capabilities)) this.plugin._setMobileTimelineFilter?.(this.filter);
  }

  setDateFilter(date) {
    this.viewMode = 'list';
    this.filter = { from: date, to: date };
    this.syncFilterControls();
    this._persistMobileTimelineFilter();
    this.render();
  }

  setInsightsFilter(filter: JournalFilter) {
    this.cancelSearchUpdate();
    this.viewMode = 'list';
    this.filter = { ...filter };
    this.syncFilterControls();
    this._persistMobileTimelineFilter();
    this.updateResults();
  }

  setViewMode(mode: 'list' | 'gallery') {
    this.viewMode = mode;
    this.updateResults(false);
  }

  async onOpen() {
    this.closed = false;
    this.journalIndexError = null;
    const root = this.contentEl;
    if (usesPhoneLayout(this.plugin.capabilities)) this.containerEl.addClass('dayline-mobile-native-view');
    root.removeClass('cal-calendar-content');
    root.addEventListener('scroll', this.thumbnailScrollHandler, { passive: true });
    if (typeof ResizeObserver !== 'undefined') {
      // A resize delivers one callback per layout tick; coalescing into a single
      // frame keeps a sidebar drag from re-measuring every container per tick.
      this.thumbnailLayoutObserver = new ResizeObserver(() => this._scheduleThumbnailVisibilityPass());
      this.thumbnailLayoutObserver.observe(root);
    }
    this.unsubscribe = this.index.subscribe(() => this.scheduleRender());
    this.render();
    startJournalIndexLoad(
      () => this.plugin.ensureJournalIndexReady
        ? this.plugin.ensureJournalIndexReady()
        : this.index.refresh(this.plugin.settings),
      () => {
        if (this.closed) return;
        this.journalIndexError = null;
        this.render();
      },
      (error) => {
        if (this.closed) return;
        this.journalIndexError = error;
        console.warn('[Dayline] Timeline journal index load failed:', error?.message || error);
        this.render();
      },
    );
  }

  onClose() {
    this.closed = true;
    this.titleEdit = null;
    this.renderToken++;
    this.thumbnailObserver?.disconnect();
    this.thumbnailObserver = null;
    this.contentEl.removeEventListener('scroll', this.thumbnailScrollHandler);
    this.thumbnailLayoutObserver?.disconnect();
    this.thumbnailLayoutObserver = null;
    if (this.thumbnailScrollTimer) window.clearTimeout(this.thumbnailScrollTimer);
    this.thumbnailScrollTimer = null;
    if (this.thumbnailVisibilityFrame != null && typeof window !== 'undefined') {
      // Cancel with the scheduler that produced the id. Handing the same number
      // to both `cancelAnimationFrame` and `clearTimeout` can cancel an
      // unrelated timer that happens to share it.
      if (this.thumbnailVisibilityFrameIsRaf) window.cancelAnimationFrame?.(this.thumbnailVisibilityFrame);
      else window.clearTimeout?.(this.thumbnailVisibilityFrame);
    }
    this.thumbnailVisibilityFrame = null;
    this.thumbnailVisibilityFrameIsRaf = false;
    if (this.mediaRefreshTimer) window.clearTimeout(this.mediaRefreshTimer);
    this.mediaRefreshTimer = null;
    this.cancelSearchUpdate();
    if (this.renderScheduleTimer) window.clearTimeout(this.renderScheduleTimer);
    this.renderScheduleTimer = null;
    this.renderScheduled = false;
    this.thumbnailVisibilityChecks.clear();
    this.thumbnailLoaders.clear();
    this.delegatedRelease?.();
    this.delegatedRelease = null;
    this.renderedCards.clear();
    this.gallery?.destroy();
    this.gallery = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (!usesPhoneLayout(this.plugin.capabilities)) {
      this.plugin.viewVisibilityController?.viewClosed('timeline')
        .then(() => this.plugin._syncDaylineRibbon())
        .catch((error) => console.warn('[Dayline] Timeline close state sync failed:', error?.message || error));
    } else {
      this.plugin._syncDaylineRibbon();
    }
    this.containerEl.removeClass('dayline-mobile-native-view');
    this.contentEl.removeClass('journal-timeline-view');
  }

  scheduleRender() {
    if (this.renderScheduled || this.closed) return;
    this.renderScheduled = true;
    this.renderScheduleTimer = window.setTimeout(() => {
      this.renderScheduleTimer = null;
      this.renderScheduled = false;
      if (!this.closed) this.render();
    }, 0);
  }

  render() {
    const root = this.contentEl;
    this._persistMobileTimelineFilter();
    const language = getDisplayLanguage(this.plugin.settings);
    if ((this.titleEdit || (this.index.isReady && !this.journalIndexError && this.renderLanguage === language))
      && root.querySelector('.journal-timeline-list')) {
      this.updateResults(false);
      this.updateFilterOptions();
      const stats = root.querySelector('.journal-timeline-stats-details');
      if (stats) {
        const open = stats.open;
        const focused = stats.contains(document.activeElement);
        const statsRow = stats.parentElement;
        stats.remove();
        this.renderStats(statsRow);
        const replacement = root.querySelector('.journal-timeline-stats-details');
        replacement.open = open;
        if (focused) replacement.querySelector('summary').focus();
      }
      return;
    }
    this.delegatedRelease?.();
    this.delegatedRelease = null;
    this.renderedCards.clear();
    this.gallery?.destroy();
    this.gallery = null;
    root.empty();
    this.renderLanguage = language;
    root.addClass('journal-timeline-view');
    this.renderToken++;
    this._renderMobileModeControls(root);
    if (this.journalIndexError) {
      root.createDiv({ cls: 'journal-index-loading journal-index-load-error', text: t(this.plugin.settings, 'journalIndexLoadFailed', { error: this.journalIndexError?.message || this.journalIndexError }) });
      return;
    }
    if (!this.index.isReady) {
      root.createDiv({ cls: 'journal-index-loading', text: t(this.plugin.settings, 'journalIndexLoading') });
      return;
    }
    const entries = this.index.filter(this.filter);

    const header = root.createDiv({ cls: 'journal-timeline-header' });
    const heading = header.createDiv({ cls: 'journal-timeline-heading' });
    heading.createEl('h2', { text: t(this.plugin.settings, 'timelineTitle') });
    heading.createDiv({ cls: 'journal-timeline-count', text: String(entries.length) });

    const actions = header.createDiv({ cls: 'journal-timeline-actions' });
    const memory = actions.createEl('button', { attr: { type: 'button', 'aria-label': t(this.plugin.settings, 'randomMemory'), title: t(this.plugin.settings, 'randomMemory') } });
    setIcon(memory, 'dices');
    memory.onclick = () => { void this.plugin.openRandomMemory(); };
    const moodButton = actions.createEl('button', {
      attr: { type: 'button', 'aria-label': t(this.plugin.settings, 'recordMood'), title: t(this.plugin.settings, 'recordMood') },
    });
    setIcon(moodButton, 'heart-pulse');
    moodButton.addEventListener('click', () => { void this.plugin.recordCurrentMood(); });
    const newButton = actions.createEl('button', {
      attr: { type: 'button', 'aria-label': t(this.plugin.settings, 'createDailyNote'), title: t(this.plugin.settings, 'createDailyNote') },
    });
    setIcon(newButton, 'file-plus-2');
    newButton.addEventListener('click', () => { void this.plugin.createDailyNoteForToday(); });
    const navigation = root.createDiv({ cls: 'dayline-timeline-navigation' });
    const modes = navigation.createDiv({ cls: 'dayline-timeline-modes', attr: { role: 'group', 'aria-label': t(this.plugin.settings, 'timelineTitle') } });
    for (const [mode, key] of [['list', 'timelineList'], ['gallery', 'photoGallery']] as const) {
      const button = modes.createEl('button', { attr: { type: 'button', 'data-mode': mode } });
      setIcon(button.createSpan({ attr: { 'aria-hidden': 'true' } }), mode === 'gallery' ? 'layout-grid' : 'list');
      button.createSpan({ text: t(this.plugin.settings, key) });
      button.onclick = () => this.setViewMode(mode);
    }
    const reports = navigation.createDiv({ cls: 'dayline-timeline-reports' });
    const search = this.renderFilters(root);
    for (const key of ['journalInsights', 'annualReview'] as const) {
      const annual = key === 'annualReview';
      const label = t(this.plugin.settings, annual ? 'annualReview' : 'openJournalInsights');
      const button = reports.createEl('button', {
        cls: annual ? 'dayline-open-review' : 'dayline-open-insights',
        text: t(this.plugin.settings, key),
        attr: { type: 'button', 'aria-label': label, title: label },
      });
      setIcon(button.createSpan({ attr: { 'aria-hidden': 'true' } }), 'arrow-up-right');
      button.onclick = () => {
        const filter = { ...this.filter };
        // A click can precede the debounced timeline search.
        if (this.searchDebounceTimer !== null) filter.query = search.value || undefined;
        void this.plugin.openJournalInsights(filter, annual);
      };
    }
    this.renderStats(root.createDiv({ cls: 'dayline-timeline-stats-row' }));
    root.createDiv({ cls: 'journal-timeline-list' });
    root.createDiv({ cls: 'dayline-photo-gallery' });
    this.renderMode(entries);
  }

  renderMode(entries: JournalEntry[]) {
    const root = this.contentEl;
    const gallery = root.querySelector<HTMLElement>('.dayline-photo-gallery');
    const list = root.querySelector<HTMLElement>('.journal-timeline-list');
    const showGallery = Boolean(gallery && this.viewMode === 'gallery');
    for (const button of root.querySelectorAll<HTMLButtonElement>('.dayline-timeline-modes button')) {
      button.setAttribute('aria-pressed', String(button.dataset.mode === (showGallery ? 'gallery' : 'list')));
    }
    if (gallery) gallery.hidden = !showGallery;
    if (list) list.hidden = showGallery;
    if (gallery && showGallery) {
      this.delegatedRelease?.cancel();
      this.thumbnailObserver?.disconnect();
      this.thumbnailLoaders.clear();
      this.thumbnailVisibilityChecks.clear();
      this.gallery ??= new JournalGalleryView(gallery, root, this.plugin);
      this.gallery.update(entries, this.filter, this.mediaRevision);
    } else if (list) {
      this.gallery?.hide();
      this.renderList(list, entries);
    }
  }

  renderStats(root) {
    const entries = this.index.getEntries();
    // `today` and the week start come from the configured timezone/settings so the
    // streak and month figures match the dates the rest of the plugin shows.
    const stats = this._journalStats(entries);
    const details = root.createEl('details', { cls: 'journal-timeline-stats-details' });
    const summary = details.createEl('summary');
    summary.createSpan({ text: t(this.plugin.settings, 'allJournalStats') });
    // A count, not "this month 10%": a percentage read like a goal the user was
    // missing. The folded line hides once open, where the third card says it.
    const written = stats.monthRecordedDays;
    const one = written === 1 ? 'One' : '';
    summary.createSpan({ cls: 'journal-timeline-stats-summary', text: t(this.plugin.settings, `monthWrittenSummary${one}`, { count: written }) });
    const section = details.createDiv({ cls: 'journal-timeline-stats' });
    const values = [
      [t(this.plugin.settings, 'currentStreak'), `${stats.currentStreak}`],
      [t(this.plugin.settings, 'longestStreak'), `${stats.longestStreak}`],
      [t(this.plugin.settings, 'monthWrittenLabel'), t(this.plugin.settings, `monthWrittenValue${one}`, { count: written })],
    ];
    for (const [label, value] of values) {
      const item = section.createDiv({ cls: 'journal-stat' });
      item.createDiv({ cls: 'journal-stat-value', text: value });
      item.createDiv({ cls: 'journal-stat-label', text: label });
    }
    if (!shouldShowTimelineMoodTrend(this.plugin.settings)) return;
    const trend = section.createDiv({ cls: 'journal-stat-trend' });
    trend.createDiv({ cls: 'journal-stat-label', text: t(this.plugin.settings, 'moodTrend') });
    const grid = trend.createDiv({ cls: 'journal-stat-trend-grid' });
    for (const item of this._moodTrend(entries)) {
      const cell = grid.createDiv({ cls: 'journal-stat-trend-cell' });
      cell.style.backgroundColor = getMoodColor(item.score);
      cell.setAttribute('aria-label', `${item.date}: ${item.score === undefined ? t(this.plugin.settings, 'noMood') : moodLabel(this.plugin.settings, item.score)}`);
      cell.title = cell.getAttribute('aria-label');
    }
  }

  /**
   * The stats block runs several passes and sorts over the whole index, and the
   * timeline re-renders on every note save. Key the result on the index
   * generation plus the day it was computed for, so a real change to the entry
   * list or a midnight rollover recomputes it and nothing else does.
   */
  _journalStats(entries) {
    const version = this.index.version;
    const day = getTodayDate(this.plugin.settings?.weatherTimezone || 'auto');
    // `weeklyMood` buckets by the configured week start, so that setting is an
    // input to the cached result too.
    const weekStart = resolveWeekStart(this.plugin.settings);
    if (this._statsCache
      && this._statsCache.version === version
      && this._statsCache.entries === entries
      && this._statsCache.day === day
      && this._statsCache.weekStart === weekStart) {
      return this._statsCache.stats;
    }
    // Only the three figures the summary shows; the full report would also build
    // three period aggregations and four mood reports nobody is looking at.
    const stats = calculateJournalStreakSummary(entries, new Date(), this.plugin.settings);
    this._statsCache = { version, entries, day, weekStart, stats };
    return stats;
  }

  _moodTrend(entries) {
    const version = this.index.version;
    const day = getTodayDate(this.plugin.settings?.weatherTimezone || 'auto');
    if (this._trendCache
      && this._trendCache.version === version
      && this._trendCache.entries === entries
      && this._trendCache.day === day) {
      return this._trendCache.trend;
    }
    const trend = buildRecentMoodTrend(entries, new Date(), 7, this.plugin.settings?.weatherTimezone);
    this._trendCache = { version, entries, day, trend };
    return trend;
  }

  /** Media changes do not alter index data, but visible thumbnail URLs may. */
  _onMediaChanged() {
    if (this.closed) return;
    this.mediaRevision++;
    // A replacement can keep the exact same link and note timestamps.
    for (const [path, { card }] of this.renderedCards) {
      if (card.classList.contains('has-thumbnail')) this.renderedCards.delete(path);
    }
    if (this.mediaRefreshTimer) window.clearTimeout(this.mediaRefreshTimer);
    this.mediaRefreshTimer = window.setTimeout(() => {
      this.mediaRefreshTimer = null;
      if (!this.closed) this.render();
    }, 100);
  }

  /** Run the search once typing pauses instead of re-filtering on every keystroke. */
  scheduleSearchUpdate() {
    this.cancelSearchUpdate();
    this.searchDebounceTimer = window.setTimeout(() => {
      this.searchDebounceTimer = null;
      if (this.closed) return;
      this.filter.query = this.filterControls?.query?.value || undefined;
      this.updateResults();
    }, SEARCH_DEBOUNCE_MS);
  }

  cancelSearchUpdate() {
    if (this.searchDebounceTimer) window.clearTimeout(this.searchDebounceTimer);
    this.searchDebounceTimer = null;
  }

  renderFilters(root: HTMLElement): HTMLInputElement {
    const filters = root.createDiv({ cls: 'journal-timeline-filter-area' });
    const row = filters.createDiv({ cls: 'journal-timeline-filter-row' });
    const query = row.createEl('input', {
      attr: { type: 'search', placeholder: t(this.plugin.settings, 'searchJournal'), 'aria-label': t(this.plugin.settings, 'searchJournal') },
    });
    query.value = this.filter.query ?? '';
    query.addEventListener('input', () => {
      this.scheduleSearchUpdate();
    });
    const filterButton = row.createEl('button', {
      attr: {
        type: 'button',
        'aria-label': this.filterMenuOpen ? t(this.plugin.settings, 'closeFilters') : t(this.plugin.settings, 'openFilters'),
        'aria-expanded': String(this.filterMenuOpen),
        title: this.filterMenuOpen ? t(this.plugin.settings, 'closeFilters') : t(this.plugin.settings, 'openFilters'),
      },
    });
    setIcon(filterButton, 'list-filter');
    this.filterButton = filterButton;
    filterButton.addEventListener('click', () => {
      this.filterMenuOpen = !this.filterMenuOpen;
      menu.hidden = !this.filterMenuOpen;
      filterButton.setAttribute('aria-expanded', String(this.filterMenuOpen));
      const label = t(this.plugin.settings, this.filterMenuOpen ? 'closeFilters' : 'openFilters');
      filterButton.setAttribute('aria-label', label);
      filterButton.title = label;
      if (!this.filterMenuOpen && menu.contains(document.activeElement)) filterButton.focus();
    });

    const menu = filters.createDiv({ cls: 'journal-timeline-filter-menu' });
    menu.hidden = !this.filterMenuOpen;
    menu.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (this.filterMenuOpen) filterButton.click();
      filterButton.focus();
    });
    const field = (key) => {
      const label = menu.createEl('label', { cls: 'journal-timeline-filter-field' });
      label.createSpan({ text: t(this.plugin.settings, key) });
      return label;
    };
    const from = field('fromDate').createEl('input', { attr: { type: 'date', 'aria-label': t(this.plugin.settings, 'fromDate'), title: t(this.plugin.settings, 'fromDate') } });
    from.value = this.filter.from ?? '';
    from.addEventListener('change', () => { this.filter.from = from.value || undefined; this.updateResults(); });
    const to = field('toDate').createEl('input', { attr: { type: 'date', 'aria-label': t(this.plugin.settings, 'toDate'), title: t(this.plugin.settings, 'toDate') } });
    to.value = this.filter.to ?? '';
    to.addEventListener('change', () => { this.filter.to = to.value || undefined; this.updateResults(); });
    const source = field('source').createEl('select', { attr: { 'aria-label': t(this.plugin.settings, 'source'), title: t(this.plugin.settings, 'source') } });
    source.createEl('option', { text: t(this.plugin.settings, 'allSources'), attr: { value: '' } });
    for (const item of this.sourceOptions()) {
      const option = source.createEl('option', { text: item.label, attr: { value: item.id } });
      option.selected = this.filter.sourceId === item.id;
    }
    source.value = this.filter.sourceId ?? '';
    source.addEventListener('change', () => { this.filter.sourceId = source.value || undefined; this.updateResults(); });
    const mood = field('mood').createEl('select', { attr: { 'aria-label': t(this.plugin.settings, 'allMoods'), title: t(this.plugin.settings, 'allMoods') } });
    mood.createEl('option', { text: t(this.plugin.settings, 'allMoods'), attr: { value: '' } });
    for (const level of MOOD_LEVELS) {
      const option = mood.createEl('option', { text: moodLabel(this.plugin.settings, level.score), attr: { value: String(level.score) } });
      option.style.color = level.color;
    }
    mood.value = this.filter.moodScore === undefined ? '' : String(this.filter.moodScore);
    mood.addEventListener('change', () => { this.filter.moodScore = mood.value === '' ? undefined : Number(mood.value); this.updateResults(); });
    const media = field('mediaFilter').createEl('select', { attr: { 'aria-label': t(this.plugin.settings, 'mediaFilter'), title: t(this.plugin.settings, 'mediaFilter') } });
    for (const [value, key] of [
      ['all', 'mediaAll'], ['any', 'mediaAny'], ['image', 'mediaImage'],
      ['video', 'mediaVideo'], ['audio', 'mediaAudio'], ['none', 'mediaNone'],
    ]) {
      const option = media.createEl('option', { text: t(this.plugin.settings, key), attr: { value } });
      option.selected = (this.filter.media || 'all') === value;
    }
    media.value = this.filter.media || 'all';
    media.addEventListener('change', () => { this.filter.media = media.value === 'all' ? undefined : media.value; this.updateResults(); });
    const location = field('locationFilter').createEl('select', { attr: { 'aria-label': t(this.plugin.settings, 'locationFilter'), title: t(this.plugin.settings, 'locationFilter') } });
    location.createEl('option', { text: t(this.plugin.settings, 'allLocations'), attr: { value: '' } });
    for (const item of buildJournalLocationOptions(this.index.getEntries())) {
      const option = location.createEl('option', {
        text: item.value === MISSING_LOCATION_FILTER ? t(this.plugin.settings, 'noLocation') : item.label,
        attr: { value: item.value },
      });
      option.selected = this.filter.location === item.value;
    }
    location.value = this.filter.location || '';
    location.addEventListener('change', () => { this.filter.location = location.value || undefined; this.updateResults(); });
    const tag = field('tagFilter').createEl('select', { attr: { 'aria-label': t(this.plugin.settings, 'tagFilter'), title: t(this.plugin.settings, 'tagFilter') } });
    tag.createEl('option', { text: t(this.plugin.settings, 'allTags'), attr: { value: '' } });
    for (const item of buildJournalTagOptions(this.index.getEntries())) {
      const option = tag.createEl('option', { text: item.label, attr: { value: item.value } });
      option.selected = this.filter.tag === item.value;
    }
    tag.value = this.filter.tag || '';
    tag.addEventListener('change', () => { this.filter.tag = tag.value || undefined; this.updateResults(); });
    const favorite = menu.createEl('label', { cls: 'journal-timeline-favorite-filter' });
    const checkbox = favorite.createEl('input', { attr: { type: 'checkbox' } });
    checkbox.checked = Boolean(this.filter.favoriteOnly);
    favorite.createSpan({ text: t(this.plugin.settings, 'favoritesOnly') });
    checkbox.addEventListener('change', () => { this.filter.favoriteOnly = checkbox.checked; this.updateResults(); });
    const clear = menu.createEl('button', { cls: 'journal-timeline-clear-filters', text: t(this.plugin.settings, 'clearFilters'), attr: { type: 'button' } });
    clear.addEventListener('click', () => this.clearFilters());
    this.filterControls = { query, from, to, sourceId: source, moodScore: mood, media, location, tag, favoriteOnly: checkbox };
    for (const select of [source, location, tag]) {
      select.addEventListener('blur', () => this.updateFilterOptions());
    }
    this.renderFilterSummary(filters);
    return query;
  }

  syncFilterControls() {
    for (const [key, control] of Object.entries(this.filterControls || {})) {
      if (key === 'favoriteOnly') control.checked = Boolean(this.filter[key]);
      else control.value = this.filter[key] ?? (key === 'media' ? 'all' : '');
    }
  }

  updateFilterOptions() {
    const options = this._filterOptions();
    const sources = options.sources;
    const locations = options.locations;
    const tags = options.tags;
    for (const [key, list] of [['sourceId', sources], ['location', locations], ['tag', tags]]) {
      const select = this.filterControls?.[key];
      if (!select || select === document.activeElement) continue;
      const current = this.filter[key] || '';
      const nextOptions = [{ value: '', label: select.options[0].textContent }, ...list];
      if (current && !nextOptions.some(item => item.value === current)) nextOptions.push({ value: current, label: current });
      // Element-wise comparison: the previous `JSON.stringify` pair built two
      // arrays of pairs per select on every index event.
      if (optionsMatch(select, nextOptions)) continue;
      select.empty();
      for (const item of nextOptions) select.createEl('option', { text: item.label, attr: { value: item.value } });
      select.value = current;
    }
  }

  /**
   * Both option lists walk the whole index and normalize every tag and location,
   * and the timeline rebuilds them on every note save. Key them on the index
   * generation.
   */
  _filterOptions() {
    const version = this.index.version;
    const entries = this.index.getEntries();
    // "No location" and the source labels are localized, so a language switch
    // has to invalidate the list even though the index did not change.
    const language = getDisplayLanguage(this.plugin.settings);
    if (this._filterOptionsCache
      && this._filterOptionsCache.version === version
      && this._filterOptionsCache.entries === entries
      && this._filterOptionsCache.language === language) {
      return this._filterOptionsCache.options;
    }
    const options = {
      sources: this.sourceOptions().map(item => ({ value: item.id, label: item.label })),
      locations: buildJournalLocationOptions(entries).map(item => ({
        value: item.value,
        label: item.value === MISSING_LOCATION_FILTER ? t(this.plugin.settings, 'noLocation') : item.label,
      })),
      tags: buildJournalTagOptions(entries),
    };
    this._filterOptionsCache = { version, entries, language, options };
    return options;
  }

  clearFilters() {
    this.cancelSearchUpdate();
    this.filter = {};
    this.syncFilterControls();
    this.updateResults();
    this.filterButton?.focus();
  }

  renderFilterSummary(root) {
    const active = [];
    if (this.filter.query?.trim()) active.push({ key: 'query', label: `${t(this.plugin.settings, 'searchJournal')}: ${this.filter.query.trim()}` });
    if (this.filter.from) active.push({ key: 'from', label: `${t(this.plugin.settings, 'fromDate')}: ${this.filter.from}` });
    if (this.filter.to) active.push({ key: 'to', label: `${t(this.plugin.settings, 'toDate')}: ${this.filter.to}` });
    if (this.filter.sourceId) {
      const source = this.sourceOptions().find((item) => item.id === this.filter.sourceId);
      active.push({ key: 'sourceId', label: `${t(this.plugin.settings, 'source')}: ${source?.label || this.filter.sourceId}` });
    }
    if (this.filter.moodScore !== undefined) active.push({ key: 'moodScore', label: moodLabel(this.plugin.settings, this.filter.moodScore) });
    if (this.filter.moodLabel) active.push({ key: 'moodLabel', label: feelingLabel(this.plugin.settings, this.filter.moodLabel) });
    if (this.filter.media) active.push({ key: 'media', label: `${t(this.plugin.settings, 'mediaFilter')}: ${this.mediaFilterLabel(this.filter.media)}` });
    if (this.filter.location) {
      const option = buildJournalLocationOptions(this.index.getEntries()).find((item) => item.value === this.filter.location);
      active.push({ key: 'location', label: `${t(this.plugin.settings, 'locationFilter')}: ${option?.value === MISSING_LOCATION_FILTER ? t(this.plugin.settings, 'noLocation') : option?.label || this.filter.location}` });
    }
    if (this.filter.tag) active.push({ key: 'tag', label: `${t(this.plugin.settings, 'tagFilter')}: #${this.filter.tag}` });
    if (this.filter.favoriteOnly) active.push({ key: 'favoriteOnly', label: t(this.plugin.settings, 'favorite') });
    this.filterButton?.classList.toggle('is-active', active.length > 0);
    if (this.filterButton) this.filterButton.dataset.count = String(active.length);
    if (active.length === 0) return;
    const summary = root.createDiv({ cls: 'journal-timeline-filter-summary' });
    for (const item of active) {
      const chip = summary.createEl('button', { cls: 'journal-filter-chip', attr: { type: 'button', 'aria-label': `${t(this.plugin.settings, 'clearFilters')}: ${item.label}` } });
      chip.dataset.filterKey = item.key;
      chip.createSpan({ text: item.label });
      setIcon(chip.createSpan({ cls: 'journal-filter-chip-remove', attr: { 'aria-hidden': 'true' } }), 'x');
      chip.addEventListener('click', () => {
        const position = active.indexOf(item);
        delete this.filter[item.key];
        this.syncFilterControls();
        this.updateResults();
        const chips = this.contentEl.querySelectorAll('.journal-filter-chip');
        (chips[Math.min(position, chips.length - 1)] || this.filterButton)?.focus();
      });
    }
  }

  sourceOptions() {
    const byId = new Map();
    for (const source of this.index.sources || []) {
      byId.set(source.id, {
        id: source.id,
        label: source.id === 'daily' ? t(this.plugin.settings, 'dailyNotes') : (source.label || source.path || source.id),
      });
    }
    for (const entry of this.index.getEntries()) {
      if (!byId.has(entry.sourceId)) byId.set(entry.sourceId, {
        id: entry.sourceId,
        label: entry.sourceId === 'daily' ? t(this.plugin.settings, 'dailyNotes') : (entry.sourceLabel || entry.sourcePath || entry.sourceId),
      });
    }
    return Array.from(byId.values());
  }

  mediaFilterLabel(value) {
    const key = value === 'all' ? 'mediaAll'
      : value === 'any' ? 'mediaAny'
        : value === 'image' ? 'mediaImage'
          : value === 'video' ? 'mediaVideo'
            : value === 'audio' ? 'mediaAudio' : 'mediaNone';
    return t(this.plugin.settings, key);
  }

  updateResults(resetPage = true) {
    const root = this.contentEl;
    this._persistMobileTimelineFilter();
    const count = root.querySelector('.journal-timeline-count');
    const entries = this.index.filter(this.filter);
    if (resetPage) this.visibleEntryLimit = TIMELINE_PAGE_SIZE;
    if (count) count.setText(String(entries.length));
    this.renderMode(entries);
    const area = root.querySelector('.journal-timeline-filter-area');
    if (area) {
      const oldSummary = area.querySelector('.journal-timeline-filter-summary');
      const focusedKey = oldSummary?.contains(document.activeElement)
        ? document.activeElement.closest('.journal-filter-chip')?.dataset.filterKey : null;
      oldSummary?.remove();
      this.renderFilterSummary(area);
      if (focusedKey) {
        [...area.querySelectorAll('.journal-filter-chip')]
          .find(chip => chip.dataset.filterKey === focusedKey)?.focus();
      }
    }
  }

  renderList(list: HTMLElement, entries = this.index.filter(this.filter)) {
    const edit = this.titleEdit;
    // A filtered draft is not part of the page plan. Its image can change
    // independently of the editor, even without a media notification.
    const draftEntry = edit && this._thumbnailEntry(edit.path);
    const draftInputs = draftEntry && this._thumbnailInputs(draftEntry);
    const refreshThumbnail = this.renderedMediaRevision !== this.mediaRevision
      || (edit && (this.failedThumbnails.has(edit.card)
        || this.thumbnailInputs.get(edit.card)?.key !== draftInputs?.key));
    // An intervening index/filter paint already consumes the media invalidation.
    this.renderedMediaRevision = this.mediaRevision;
    if (this.mediaRefreshTimer != null) window.clearTimeout(this.mediaRefreshTimer);
    this.mediaRefreshTimer = null;
    const focused = list.contains(document.activeElement) ? document.activeElement : null;
    const editingFocused = edit?.card.contains(document.activeElement);
    const focusedPath = focused?.closest('.journal-timeline-entry')?.dataset.path;
    const focusedTitle = focused?.classList.contains('journal-timeline-entry-title');
    const focusedFavorite = focused?.classList.contains('dayline-card-favorite');
    const loadingMore = focused?.classList.contains('journal-timeline-load-more');
    const previousCount = list.querySelectorAll<HTMLElement>('.journal-timeline-entry').length;
    this.renderToken++;
    if (!edit || refreshThumbnail) {
      this.thumbnailObserver?.disconnect();
      this.thumbnailObserver = null;
      this.thumbnailVisibilityChecks.clear();
      this.thumbnailLoaders.clear();
    } else {
      for (const map of [this.thumbnailVisibilityChecks, this.thumbnailLoaders]) {
        for (const container of map.keys()) {
          if (edit.card.contains(container)) continue;
          this.thumbnailObserver?.unobserve(container);
          map.delete(container);
        }
      }
    }
    if (edit && draftEntry) {
      const star = edit.card.querySelector<HTMLButtonElement>('.dayline-card-favorite');
      if (star) this.syncFavorite(star, draftEntry);
    }
    if (edit && refreshThumbnail) {
      // Only replace the thumbnail. The editor, focus and save error belong to the live draft.
      this.fallbackThumbnails.delete(edit.card);
      this.failedThumbnails.delete(edit.card);
      this.thumbnailInputs.delete(edit.card);
      edit.card.querySelector('.journal-timeline-thumbnail')?.remove();
      edit.card.classList.toggle('has-thumbnail', Boolean(draftInputs));
      if (draftInputs) this._renderThumbnail(edit.card, draftEntry, draftInputs, this.renderToken);
    } else if (edit) {
      // A draft may be outside the results, including when the list is empty.
      this.fallbackThumbnails.get(edit.card)?.();
    }
    const editIndex = edit ? entries.findIndex(entry => entry.path === edit.path) : -1;
    // A matching draft stays in the results, even if a refresh moves it beyond the current page.
    if (editIndex >= this.visibleEntryLimit) this.visibleEntryLimit = editIndex + 1;
    let pending = this.contentEl.querySelector('.journal-timeline-pending-edit');
    if (edit && editIndex === -1) {
      if (!pending) {
        pending = this.contentEl.createDiv({ cls: 'journal-timeline-pending-edit' });
        this.contentEl.insertBefore(pending, list);
        pending.createDiv({ text: t(this.plugin.settings, 'unsavedTitle'), attr: { role: 'status' } });
      }
      this.moveTitleEditCard(pending);
    }
    this._ensureListDelegation(list, edit && editIndex === -1 ? pending : null);
    this.delegatedRelease.cancel();
    if (!edit) pending?.remove();
    if (entries.length === 0) {
      // Nothing survives an empty result set, so the previous cards have to go
      // before the empty state is drawn.
      for (const child of [...list.childNodes]) {
        if (child !== edit?.card) child.remove();
      }
      this.renderedCards = new Map();
      const empty = list.createDiv({ cls: 'journal-timeline-empty' });
      const hasEntries = this.index.getEntries().length > 0;
      empty.createDiv({ text: t(this.plugin.settings, hasEntries ? 'noResults' : 'noJournalEntries') });
      const action = empty.createEl('button', { text: t(this.plugin.settings, hasEntries ? 'clearFilters' : 'createDailyNote'), attr: { type: 'button' } });
      action.addEventListener('click', () => {
        if (hasEntries) this.clearFilters();
        else void this.plugin.createDailyNoteForToday();
      });
      if (focused && !editingFocused) action.focus();
      return;
    }
    const pageEntries = entries.slice(0, this.visibleEntryLimit);
    // Groups read from the full filtered list, not the rendered page, so a
    // day is never split by the "show more" boundary.
    const dayGroups = timelineDayGroups(entries);
    const settingsToken = `${getDisplayLanguage(this.plugin.settings)}|${shouldShowTimelineTitles(this.plugin.settings) ? 1 : 0}|${this.plugin.capabilities?.coarsePointer ? 1 : 0}`;
    // Decide what survives before touching the DOM: an unchanged card keeps its
    // nodes, its loaded thumbnail and its observers instead of being rebuilt.
    const plan = pageEntries.map((entry, index) => {
      const fingerprint = this._cardFingerprint(entry, dayGroups[index], settingsToken);
      const existing = this.renderedCards.get(entry.path);
      // The entry being edited is represented by the draft card, not by a card
      // this render owns, so it must never survive as a stale duplicate.
      const reusable = existing && existing.fingerprint === fingerprint
        && !(edit && entry.path === edit.path)
        && this._cardReusable(existing.card)
        ? existing.card
        : null;
      return { entry, index, fingerprint, card: reusable };
    });
    const survivors = new Set(plan.map((step) => step.card).filter(Boolean));
    if (edit) survivors.add(edit.card);
    for (const child of [...list.childNodes]) {
      if (!survivors.has(child)) child.remove();
    }
    const nextCards: typeof this.renderedCards = new Map();

    let month;
    let beforeEdit = editIndex >= 0 && edit.card.parentElement === list;
    const positionNewNode = (node: HTMLElement) => {
      if (beforeEdit) list.insertBefore(node, edit.card);
    };
    for (const step of plan) {
      const { entry, index } = step;
      const key = entry.date.slice(0, 7);
      if (key !== month) {
        month = key;
        const locale = localeForSettings(this.plugin.settings);
        const label = cachedDateTimeFormatter(timelineMonthFormatters, locale,
          { year: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${key}-01T12:00:00Z`));
        positionNewNode(list.createEl('h3', { cls: 'journal-timeline-month', text: label }));
      }
      if (edit && entry.path === edit.path) {
        this.moveTitleEditCard(list);
        beforeEdit = false;
        continue;
      }
      let card = step.card;
      if (card) {
        list.appendChild(card);
        this.fallbackThumbnails.get(card)?.();
      } else {
        card = this.renderEntry(list, entry, this.renderToken, dayGroups[index]);
      }
      this.entryCards.set(card, entry);
      nextCards.set(entry.path, { card, fingerprint: step.fingerprint });
      positionNewNode(card);
    }
    this.renderedCards = nextCards;
    if (editIndex >= 0) pending?.remove();
    if (entries.length > this.visibleEntryLimit) {
      const remaining = Math.min(TIMELINE_PAGE_SIZE, entries.length - this.visibleEntryLimit);
      const button = list.createEl('button', {
        cls: 'journal-timeline-load-more',
        text: t(this.plugin.settings, 'showMoreEntries', { count: remaining }),
        attr: { type: 'button' },
      });
      button.addEventListener('click', () => {
        this.visibleEntryLimit += TIMELINE_PAGE_SIZE;
        this.renderList(list, entries);
      });
    }
    if (focused && !editingFocused) {
      const cards = [...list.querySelectorAll<HTMLElement>('.journal-timeline-entry')];
      const card = loadingMore ? cards[previousCount] : cards.find(item => item.dataset.path === focusedPath);
      ((focusedTitle && card?.querySelector<HTMLElement>('.journal-timeline-entry-title'))
        || (focusedFavorite && card?.querySelector<HTMLElement>('.dayline-card-favorite')) || card || this.filterButton)?.focus({ preventScroll: true });
    }
  }

  moveTitleEditCard(parent) {
    const edit = this.titleEdit;
    if (!edit || edit.card.parentElement === parent) return;
    const active = document.activeElement;
    const focused = edit.card.contains(active);
    const selection = [edit.input.selectionStart, edit.input.selectionEnd, edit.input.selectionDirection];
    // Moving a focused editor can blur it; that blur must not submit the draft.
    edit.moving = true;
    try {
      parent.append(edit.card);
      if (focused && document.activeElement !== active) {
        active.focus({ preventScroll: true });
        if (active === edit.input) edit.input.setSelectionRange(...selection);
      }
    } finally {
      edit.moving = false;
    }
  }

  renderEntry(list: HTMLElement, entry: JournalEntry, token: number, dayGroup = {}) {
    // Callers that render a card directly still need the list's delegated
    // handlers; binding is idempotent.
    this._ensureListDelegation(list);
    const inputs = this._thumbnailInputs(entry);
    const scoreClass = entry.mood ? `mood-score-${entry.mood.score}` : 'mood-score-none';
    const card = list.createEl('article', { cls: `journal-timeline-entry ${scoreClass}${inputs ? ' has-thumbnail' : ''}` });
    this.entryCards.set(card, entry);
    card.tabIndex = 0;
    card.dataset.path = entry.path;
    card.setAttribute('aria-label', `${entry.date}, ${formatJournalDate(entry.date, this.plugin.settings)}${entry.title ? `: ${entry.title}` : ''}`);
    const dateColumn = card.createDiv({ cls: 'journal-timeline-entry-date-column' });
    // A card continuing the same journal date omits the repeated weekday/day
    // glyph; the group's first card is the only one that carries it.
    if (!dayGroup.sameDayAsPrevious) {
      const dateParts = timelineDateParts(entry.date, this.plugin.settings);
      dateColumn.createSpan({ cls: 'journal-timeline-entry-weekday', text: dateParts.weekday });
      dateColumn.createSpan({ cls: 'journal-timeline-entry-day', text: dateParts.day });
    }
    if (dayGroup.sameDayAsNext) card.addClass('has-same-day-next');
    const body = card.createDiv({ cls: 'journal-timeline-entry-body' });
    // A frontmatter title is a deliberate choice by the user (the inline editor
    // writes one), so only inferred titles are screened against template filler
    // — otherwise typing `Freewrite` looked like the title was never saved.
    const title = displayedTimelineTitle(entry, isGenericJournalTitle);
    if (shouldShowTimelineTitles(this.plugin.settings)) body.createEl('h3', {
      cls: `journal-timeline-entry-title${title ? '' : ' is-placeholder'}`,
      text: title || t(this.plugin.settings, 'untitledJournalTitle'),
      attr: {
        role: 'button',
        tabindex: '0',
        'aria-label': title
          ? `${t(this.plugin.settings, 'editJournalTitle')}: ${title}`
          : t(this.plugin.settings, 'addJournalTitle'),
        title: title ? t(this.plugin.settings, 'editJournalTitle') : t(this.plugin.settings, 'addJournalTitle'),
      },
    });
    const top = body.createDiv({ cls: 'journal-timeline-entry-top' });
    top.createEl('time', { cls: 'journal-timeline-entry-iso', text: entry.date, attr: { datetime: entry.date } });
    const favorite = card.createEl('button', { cls: 'dayline-card-favorite', attr: { type: 'button' } });
    this.syncFavorite(favorite, entry);
    if (entry.excerpt) body.createDiv({ cls: 'journal-timeline-excerpt', text: entry.excerpt });
    const time = timelineEntryTime(entry, this.plugin.settings);
    if (time) {
      const meta = body.createDiv({ cls: 'journal-timeline-meta' });
      meta.createEl('time', {
        text: t(this.plugin.settings, entry.modifiedAt ? 'updatedAt' : 'createdAt', { time }),
        attr: { datetime: new Date(entry.modifiedAt || entry.createdAt).toISOString() },
      });
    }
    if (inputs) this._renderThumbnail(card, entry, inputs, token);
    return card;
  }

  private syncFavorite(star: HTMLButtonElement, entry: JournalEntry): void {
    star.setAttribute('aria-pressed', String(Boolean(entry.favorite)));
    star.setAttribute('aria-label', t(this.plugin.settings, entry.favorite ? 'unfavorite' : 'favorite'));
    setIcon(star, 'star');
  }

  _thumbnailEntry(path: string): JournalEntry | undefined {
    return this.index.getEntry
      ? this.index.getEntry(path)
      : this.index.getEntries().find(item => item.path === path);
  }

  _thumbnailInputs(entry?: JournalEntry): ThumbnailInputs | undefined {
    if (!entry) return;
    const links = displayableJournalMedia(entry);
    const cover = entry.cover && createMediaAttachment(entry.cover, entry.path);
    const validCover = cover && cover.kind !== 'unknown' ? cover : undefined;
    if (links.length) return { links, validCover, key: JSON.stringify([validCover, links]) };
  }

  _renderThumbnail(card: HTMLElement, entry: JournalEntry, inputs: ThumbnailInputs, token: number) {
    this.thumbnailInputs.set(card, inputs);
    const hasPhotos = inputs.links.some(item => item.kind === 'image');
    const thumbnail = hasPhotos
      ? card.createEl('button', { cls: 'journal-timeline-thumbnail', attr: { type: 'button', 'aria-label': t(this.plugin.settings, 'photoGallery') + ' · ' + entry.date } })
      : card.createDiv({ cls: 'journal-timeline-thumbnail' });
    const image = thumbnail.createEl('img', { attr: { alt: entry.title || entry.date, loading: 'lazy' } });
    if (inputs.links.length > 1) thumbnail.createSpan({ cls: 'journal-timeline-thumbnail-count', text: `+${inputs.links.length - 1}` });
    this.observeThumbnail(card, thumbnail, image, entry.path, inputs, token);
  }

  /**
   * Everything about a card that its DOM depends on.
   *
   * A re-index replaces the entry object even when nothing the card shows
   * changed, so identity is useless for reuse; this compares what is rendered.
   * The settings token covers the labels and the title toggle, so a language or
   * settings change rebuilds every card.
   */
  _cardFingerprint(entry, dayGroup, settingsToken) {
    return JSON.stringify([
      settingsToken, entry.path, entry.date, entry.title, entry.explicitTitle,
      entry.excerpt, entry.favorite, entry.mood?.score, entry.cover,
      entry.modifiedAt, entry.createdAt, entry.attachments, entry.media,
      dayGroup.sameDayAsPrevious, dayGroup.sameDayAsNext,
    ]);
  }

  /**
   * Whether a card's DOM can stand in for a freshly built one.
   *
   * A card whose thumbnail is still loading would lose its pending loader, and
   * a card holding an inline title editor carries state a rebuild would clear.
   */
  _cardReusable(card) {
    if (this.failedThumbnails.has(card) || card.querySelector('.journal-timeline-entry-title input')) return false;
    const thumbnail = card.querySelector('.journal-timeline-thumbnail');
    return !thumbnail || (thumbnail.classList.contains('is-loaded')
      && !thumbnail.querySelector('img')?.src.startsWith('blob:'));
  }

  editTitleInline(editor: HTMLElement, path: string, initialTitle: string) {
    if (this.titleEdit || editor.dataset.editing === 'true') return;
    editor.dataset.editing = 'true';
    editor.classList.add('is-editing');
    editor.classList.remove('is-placeholder');
    editor.setAttribute('role', 'group');
    editor.removeAttribute('tabindex');
    editor.textContent = '';
    const input = createEl('input');
    input.type = 'text';
    input.value = initialTitle;
    input.maxLength = 200;
    input.placeholder = t(this.plugin.settings, 'untitledJournalTitle');
    input.setAttribute('aria-label', t(this.plugin.settings, 'editJournalTitle'));
    editor.append(input);
    const edit = this.titleEdit = { path, card: editor.closest('.journal-timeline-entry'), editor, input };

    let settled = false;
    let saving = false;
    let failed = false;
    const restore = (focus) => {
      settled = true;
      this.titleEdit = null;
      if (this.closed) return;
      this.render();
      if (!focus) return;
      const card = [...this.contentEl.querySelectorAll<HTMLElement>('.journal-timeline-entry')].find(item => item.dataset.path === path);
      (card?.querySelector<HTMLElement>('.journal-timeline-entry-title') || card || this.filterButton)?.focus();
    };
    const finish = async (save) => {
      if (settled || saving) return;
      if (!save || input.value === initialTitle) {
        restore(document.activeElement === input);
        return;
      }
      saving = true;
      const disabledFocusedInput = document.activeElement === input;
      let focusMovedAway = false;
      const trackFocus = (event: FocusEvent) => {
        if (!editor.contains(event.target as Node | null) && event.target !== document.body) focusMovedAway = true;
      };
      document.addEventListener('focusin', trackFocus);
      const shouldRestoreFocus = () => editor.contains(document.activeElement)
        || (disabledFocusedInput && !focusMovedAway && document.activeElement === document.body);
      input.disabled = true;
      editor.setAttribute('aria-busy', 'true');
      editor.querySelector('.journal-title-save-error')?.remove();
      try {
        await this.plugin.saveJournalTitle(path, input.value);
        restore(shouldRestoreFocus());
      } catch (error) {
        if (this.closed) return;
        const focus = shouldRestoreFocus();
        failed = true;
        input.disabled = false;
        const message = editor.createDiv({ cls: 'journal-title-save-error' });
        message.createDiv({ text: t(this.plugin.settings, 'journalTitleSaveFailed', { error: error?.message || error }), attr: { role: 'alert' } });
        const retry = message.createEl('button', { text: t(this.plugin.settings, 'retry'), attr: { type: 'button' } });
        retry.addEventListener('click', (event) => { event.stopPropagation(); void finish(true); });
        const cancel = message.createEl('button', { text: t(this.plugin.settings, 'cancel'), attr: { type: 'button' } });
        cancel.addEventListener('click', (event) => { event.stopPropagation(); restore(true); });
        if (focus) input.focus();
      } finally {
        document.removeEventListener('focusin', trackFocus);
        saving = false;
        editor.removeAttribute('aria-busy');
      }
    };
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        void finish(true);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        void finish(false);
      }
    });
    input.addEventListener('blur', () => { if (!failed && !edit.moving) void finish(true); });
    input.addEventListener('click', (event) => event.stopPropagation());
    input.addEventListener('pointerdown', (event) => event.stopPropagation());
    input.focus();
    input.select();
  }

  observeThumbnail(card: HTMLElement, container: HTMLElement, image: HTMLImageElement, path: string, inputs: ThumbnailInputs, token: number) {
    const revision = this.mediaRevision;
    const { links, validCover } = inputs;
    const version = this.index.version;
    const current = () => {
      if (revision !== this.mediaRevision || this.closed || !card.isConnected
        || !card.contains(container) || this.thumbnailInputs.get(card) !== inputs) return false;
      const draft = card === this.titleEdit?.card;
      if (!draft && token !== this.renderToken && this.renderedCards.get(path)?.card !== card) return false;
      // refreshFile publishes before the scheduled render. Do not apply the
      // previous lookup or its decode events in that gap.
      if ((draft || version !== this.index.version)
        && this._thumbnailInputs(this._thumbnailEntry(path))?.key !== inputs.key) {
        this.failedThumbnails.add(card);
        return false;
      }
      return true;
    };
    let started = false;
    const resolveCover = async () => {
      // Only a loaded fallback registers another attempt. Removing it before
      // awaiting coalesces paints while the same card's lookup is in flight.
      this.fallbackThumbnails.delete(card);
      const media = this.plugin.mediaService;
      let result;
      try {
        result = media?.loadFirstCover
          ? await media.loadFirstCover(links, validCover)
          : await this.plugin.thumbnailService.loadFirst(links.map((item) => item.link || item.normalizedLink), path);
      } catch (error) {
        console.warn('[Dayline] Timeline thumbnail load failed:', error);
      }
      if (!current()) return;
      const preferred = isPreferredThumbnail(result, links, validCover);
      if (container.classList.contains('is-loaded')) {
        if (!result?.url || image.getAttribute('src') === result.url) {
          if (!result?.url || !preferred) this.fallbackThumbnails.set(card, resolveCover);
          return;
        }
        // Keep the previous image while resolving. A new node isolates late
        // decode events from the old URL and leaves the editor untouched.
        container.removeClass('is-loaded');
        const old = image;
        image = container.createEl('img', { attr: { alt: old.alt, loading: 'lazy' } });
        old.replaceWith(image);
      }
      const target = image;
      const missing = () => {
        if (!current() || !container.contains(target)) return;
        this.fallbackThumbnails.delete(card);
        this.failedThumbnails.add(card);
        card.removeClass('has-thumbnail');
        container.remove();
      };
      if (!result?.url) { missing(); return; }
      target.addEventListener('load', () => {
        if (!current() || !container.contains(target)) return;
        container.addClass('is-loaded');
        if (!preferred) this.fallbackThumbnails.set(card, resolveCover);
      }, { once: true });
      target.addEventListener('error', missing, { once: true });
      target.src = result.url;
    };
    const load = () => {
      if (started || revision !== this.mediaRevision) return;
      if (card === this.titleEdit?.card && !current()) return;
      started = true;
      this.thumbnailLoaders.delete(container);
      this.thumbnailVisibilityChecks.delete(container);
      return resolveCover();
    };
    if (typeof IntersectionObserver === 'undefined') { void load(); return; }
    this.thumbnailObserver ??= new IntersectionObserver((observations) => {
      for (const observation of observations) {
        if (!observation.isIntersecting) continue;
        this.thumbnailObserver?.unobserve(observation.target);
        this.thumbnailLoaders.get(observation.target)?.();
      }
    }, { root: this.contentEl, rootMargin: '160px' });
    this.thumbnailObserver.observe(container);
    this.thumbnailLoaders.set(container, () => { void load(); });
    const checkVisible = (rootRect) => {
      if ((token !== this.renderToken && card !== this.titleEdit?.card) || !container.isConnected) return;
      // Measuring the root once per pass rather than once per card keeps a
      // 50-card page at one forced layout instead of fifty.
      const bounds = rootRect || this.contentEl.getBoundingClientRect();
      const rect = container.getBoundingClientRect();
      if (rect.bottom >= bounds.top - 160 && rect.top <= bounds.bottom + 160) void load();
    };
    this.thumbnailVisibilityChecks.set(container, checkVisible);
    this._scheduleThumbnailVisibilityPass();
  }

  /** A filtered draft lives in a sibling of the results, outside their event path. */
  _ensureListDelegation(list: HTMLElement, pending = this.delegatedRelease?.pending) {
    const coarsePointer = Boolean(this.plugin.capabilities?.coarsePointer);
    const current = this.delegatedRelease;
    if (current?.list === list && current.pending === pending && current.coarsePointer === coarsePointer) return;
    current?.();
    const results = this._bindCardDelegation(list, coarsePointer);
    const draft = pending && this._bindCardDelegation(pending, coarsePointer, true);
    this.delegatedRelease = Object.assign(() => {
      results();
      draft?.();
    }, { list, pending, coarsePointer, cancel: () => { results.cancel(); draft?.cancel(); } });
  }

  _bindCardDelegation(list: HTMLElement, coarsePointer: boolean, draftOnly = false) {
    const cardFor = (target: Element): HTMLElement | null => {
      const card = target?.closest?.<HTMLElement>('.journal-timeline-entry');
      if (!card || !this.entryCards.has(card) || card.parentElement !== list) return null;
      if (draftOnly && card !== this.titleEdit?.card) return null;
      return card;
    };
    const editTitle = (event: Event, title: HTMLElement) => {
      const card = cardFor(title);
      if (!card?.dataset.path) return;
      event.preventDefault();
      event.stopPropagation();
      // A queued index refresh may already hold a different title.
      this.editTitleInline(title, card.dataset.path,
        title.classList.contains('is-placeholder') ? '' : title.textContent ?? '');
    };
    const click = (event: MouseEvent) => {
      const target = event.target as Element;
      const card = cardFor(target);
      const entry = card && this.entryCards.get(card);
      if (entry && target.closest('.dayline-card-favorite')) {
        event.stopPropagation();
        void this.plugin.toggleJournalFavorite(entry.path, entry).catch(() => new Notice(t(this.plugin.settings, 'journalActionFailed')));
        return;
      }
      if (entry && target.closest('button.journal-timeline-thumbnail')) {
        event.stopPropagation();
        this.plugin.openJournalPhotoLightbox(entry);
        return;
      }
      const title = target.closest<HTMLElement>('.journal-timeline-entry-title');
      if (title) editTitle(event, title);
    };
    const contextmenu = (event: MouseEvent) => {
      const target = event.target as Element;
      const card = cardFor(target);
      const entry = card && this.entryCards.get(card);
      if (this.plugin.capabilities?.isMobile || !entry || target.closest('input, textarea')) return;
      event.preventDefault();
      const menu = new Menu();
      populateJournalMenu(menu, this.plugin.settings, buildTimelineCardMenuSpec(entry), {
        open: () => this.openEntry(entry.path),
        editTitle: () => {
          const current = this.renderedCards.get(entry.path)?.card ?? card;
          if (!current.isConnected || this.titleEdit) return;
          const title = current.querySelector<HTMLElement>('.journal-timeline-entry-title');
          if (title) editTitle(event, title);
          else {
            const body = current.querySelector<HTMLElement>('.journal-timeline-entry-body');
            if (!body) return;
            const editor = body.createEl('h3', { cls: 'journal-timeline-entry-title' });
            body.prepend(editor);
            this.editTitleInline(editor, entry.path, displayedTimelineTitle(entry, isGenericJournalTitle));
          }
        },
        mood: () => this.plugin.openMoodPicker(entry.path),
        toggleFavorite: () => this.plugin.toggleJournalFavorite(entry.path, entry),
        chooseCover: () => this.plugin.openJournalPhotoLightbox(entry),
      });
      menu.showAtMouseEvent(event);
    };
    const keydown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target?.closest?.('.journal-timeline-entry-title')) {
        if (target.matches('.journal-timeline-entry-title') && (event.key === 'Enter' || event.key === ' ')) {
          editTitle(event, target);
        }
        return;
      }
      const card = cardFor(target);
      if (!card?.dataset.path) return;
      if (shouldOpenTimelineEntryFromKey(event)) {
        event.preventDefault();
        void this.openEntry(card.dataset.path);
      } else if (!isInteractiveTimelineTarget(target) && event.key.toLowerCase() === 'm') {
        event.preventDefault();
        void this.plugin.openMoodPicker(card.dataset.path);
      }
    };
    list.addEventListener('click', click);
    list.addEventListener('keydown', keydown);
    list.addEventListener('contextmenu', contextmenu);
    const release = bindOpenOnPointer(list, {
      coarsePointer,
      shouldOpen: (target) => Boolean(cardFor(target))
        && !target.closest('.journal-timeline-entry-title') && shouldOpenTimelineEntryFromPointer(target),
      onOpen: (_, target) => {
        const card = cardFor(target);
        if (card) void this.openEntry(card.dataset.path);
      },
    });
    return Object.assign(() => {
      release();
      list.removeEventListener('click', click);
      list.removeEventListener('keydown', keydown);
      list.removeEventListener('contextmenu', contextmenu);
    }, { cancel: release.cancel });
  }

  /** Coalesce the first visibility pass and throttle subsequent scrolling. */
  _scheduleThumbnailVisibilityPass(throttleMs = 0) {
    if (this.closed) return;
    if (throttleMs > 0) {
      if (this.thumbnailScrollTimer) return;
      this.thumbnailScrollTimer = window.setTimeout(() => {
        this.thumbnailScrollTimer = null;
        this._runThumbnailVisibilityPass();
      }, throttleMs);
      return;
    }
    if (this.thumbnailVisibilityFrame != null) return;
    const run = () => {
      this.thumbnailVisibilityFrame = null;
      this.thumbnailVisibilityFrameIsRaf = false;
      this._runThumbnailVisibilityPass();
    };
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      this.thumbnailVisibilityFrame = window.requestAnimationFrame(run);
      this.thumbnailVisibilityFrameIsRaf = true;
    } else if (typeof window !== 'undefined') {
      this.thumbnailVisibilityFrame = window.setTimeout(run, 0);
      this.thumbnailVisibilityFrameIsRaf = false;
    } else {
      run();
    }
  }

  _runThumbnailVisibilityPass() {
    if (this.closed || this.thumbnailVisibilityChecks.size === 0) return;
    const rootRect = this.contentEl.getBoundingClientRect();
    for (const check of [...this.thumbnailVisibilityChecks.values()]) check(rootRect);
  }

  async openEntry(path) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) {
      new Notice(t(this.plugin.settings, 'timelineOpenFailed', { error: path }));
      return;
    }
    try {
      if (this.plugin.openJournalFile) {
        await this.plugin.openJournalFile(file);
      } else {
        const phoneMode = usesPhoneLayout(this.plugin.capabilities);
        const daylineLeaf = phoneMode ? getPreferredDaylineLeaf(this.app.workspace) : null;
        const leaf = getJournalOpenLeaf(this.app.workspace, phoneMode, daylineLeaf);
        if (!leaf) throw new Error('No markdown leaf is available');
        await leaf.openFile(file);
      }
    } catch (error) {
      console.warn('[Dayline] Open timeline entry failed:', error?.message || error);
      new Notice(t(this.plugin.settings, 'timelineOpenFailed', { error: error?.message || error }));
    }
  }
}

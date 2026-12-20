import { Menu, setIcon } from 'obsidian';
import { buildAnnualReview, exportReport, renderAnnualReview } from './annual-review';
import type DaylinePlugin from './plugin';
import type { JournalEntry, JournalFilter } from './types';
import { buildJournalInsights, buildYearArchive, projectDays, type JournalInsights } from './journal-insights';
import { feelingLabel, formatCalendarMonth, formatMemoryDate, getCalendarGridOffset, getDisplayLanguage, LOCALE_TAGS, moodLabel, t } from './i18n';
import { getMoodColor, MOOD_LEVELS } from './mood';
import type { MoodReportPeriod } from './mood-reports';

const PANELS = [['calendar', 'insightsPixels'], ['trend', 'insightsTrends'], ['labels', 'insightsTags']] as const;
const PERIODS = [['week', 'insightsWeek'], ['month', 'insightsMonth'], ['year', 'insightsAnnual']] as const;
const DAY_STEPS: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 };

export class JournalInsightsView {
  private entries: JournalEntry[] = [];
  private filter: JournalFilter = {};
  private model?: JournalInsights;
  private calendar?: Pick<JournalInsights, 'year' | 'days'>;
  private year?: number;
  private month?: number;
  private period: MoodReportPeriod = 'month';
  private panel = 'trend';
  private annualReview = false;
  private menu?: Menu;
  private readonly byDate = new Map<string, JournalEntry>();

  constructor(
    private readonly host: HTMLElement,
    private readonly plugin: DaylinePlugin,
    private readonly onFilter: (filter: JournalFilter) => void,
    private readonly onOpen: (entry: JournalEntry) => void,
  ) {
    for (const { score } of MOOD_LEVELS) host.style.setProperty(`--insight-mood-${score}`, getMoodColor(score));
    host.addEventListener('click', this.click);
    host.addEventListener('keydown', this.keydown);
    host.addEventListener('focusin', this.showDay);
    host.addEventListener('focusout', this.hideDay);
    host.addEventListener('pointerover', this.showDay);
    host.addEventListener('pointerout', this.hideDay);
  }

  setAnnualReview(enabled: boolean): void {
    this.annualReview = enabled;
  }

  update(entries: JournalEntry[], filter: JournalFilter): void {
    this.entries = entries;
    this.filter = { ...filter };
    this.model = buildJournalInsights(entries, this.year, new Date(), this.plugin.settings);
    if (this.year !== undefined) this.year = this.model.year;
    this.paint(this.model);
  }

  /** Render just the calendar in Markdown without computing trends or label reports. */
  updateCalendar(entries: JournalEntry[], year: number): void {
    this.host.empty();
    this.host.createDiv({ cls: 'dayline-insights-calendar' });
    this.renderCalendar({ year, days: projectDays(entries, year) });
  }

  hide(): void {
    this.menu?.hide();
    this.model = undefined;
    this.calendar = undefined;
    this.month = undefined;
    this.entries = [];
    this.byDate.clear();
    this.host.empty();
  }

  destroy(): void {
    this.host.removeEventListener('click', this.click);
    this.host.removeEventListener('keydown', this.keydown);
    this.host.removeEventListener('focusin', this.showDay);
    this.host.removeEventListener('focusout', this.hideDay);
    this.host.removeEventListener('pointerover', this.showDay);
    this.host.removeEventListener('pointerout', this.hideDay);
    this.hide();
  }

  private chooseYear(year: number, focus = '.dayline-insights-year'): void {
    this.year = year;
    this.month = undefined;
    this.update(this.entries, this.filter);
    const target = this.host.querySelector<HTMLButtonElement>(focus);
    const button = target?.disabled ? this.host.querySelector<HTMLButtonElement>('.dayline-insights-year') : target;
    button?.focus({ preventScroll: true });
  }

  private showMenu(button: HTMLButtonElement, menu: Menu, alignment: 'center' | 'end'): void {
    this.menu?.hide();
    this.menu = menu;
    button.setAttribute('aria-expanded', 'true');
    menu.onHide(() => {
      button.setAttribute('aria-expanded', 'false');
      if (this.menu === menu) this.menu = undefined;
    });
    const rect = button.getBoundingClientRect();
    const doc = button.ownerDocument;
    const left = alignment === 'end';
    // Obsidian anchors menus at an edge. Center the roughly 272px archive under its year.
    const x = left ? rect.right : Math.max(0, rect.left + rect.width / 2 - 136);
    menu.setUseNativeMenu(false).showAtPosition({ x, y: rect.bottom + 4, left }, doc);
  }

  private showYears(button: HTMLButtonElement, model: JournalInsights): void {
    const menu = new Menu();
    const { months, peak } = buildYearArchive(this.entries, model.years);
    for (const [year, counts] of months) {
      const title = createFragment();
      const row = title.createSpan({ cls: 'dayline-year-option' });
      row.createSpan({ text: String(year) });
      const spark = row.createSpan({ cls: 'dayline-year-spark', attr: { 'aria-hidden': 'true' } });
      for (const count of counts) {
        const bar = spark.createSpan();
        if (count) bar.style.setProperty('--dayline-month-height', Math.max(8, count / peak * 100) + '%');
      }
      const count = counts.reduce((sum, value) => sum + value, 0);
      row.createSpan({ text: t(this.plugin.settings, 'calendarEntryCount', { count }) });
      menu.addItem(item => item.setTitle(title).setChecked(year === model.year).onClick(() => this.chooseYear(year)));
    }
    this.showMenu(button, menu, 'center');
  }

  private renderYear(model: JournalInsights): void {
    const nav = this.host.createDiv({ cls: 'dayline-year-nav', attr: { role: 'group', 'aria-label': this.text('year') } });
    const index = model.years.indexOf(model.year);
    const arrow = (direction: 'previous' | 'next', year: number | undefined) => {
      const previous = direction === 'previous';
      const label = this.text(previous ? 'previousYear' : 'nextYear');
      const button = nav.createEl('button', {
        attr: { type: 'button', 'aria-label': label, title: label, 'data-step': direction },
      });
      setIcon(button, previous ? 'chevron-left' : 'chevron-right');
      if (year === undefined) button.disabled = true;
      else button.onclick = () => this.chooseYear(year, '[data-step="' + direction + '"]');
    };
    arrow('previous', model.years[index + 1]);
    const year = new Intl.DateTimeFormat(this.locale, { year: 'numeric' }).format(new Date(model.year, 0, 1));
    const picker = nav.createEl('button', {
      cls: 'dayline-insights-year', text: year,
      attr: { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'data-year': model.year },
    });
    setIcon(picker.createSpan({ attr: { 'aria-hidden': 'true' } }), 'chevron-down');
    picker.onclick = () => this.showYears(picker, model);
    arrow('next', model.years[index - 1]);
  }

  private readonly click = (event: MouseEvent): void => {
    const button = (event.target as Element).closest('button');
    if (!button || !this.host.contains(button)) return;
    const { date, month, panel, period, score, label } = button.dataset;
    if (date) {
      const entry = this.byDate.get(date);
      if (entry) this.onOpen(entry);
    } else if (month !== undefined && this.calendar) {
      const previous = this.month;
      this.month = month ? Number(month) : undefined;
      this.renderCalendar(this.calendar);
      const focus = month ? '[data-date][tabindex="0"]' : `[data-month="${previous}"]`;
      this.host.querySelector<HTMLElement>(focus)?.focus();
    } else if (!this.model) {
      return;
    } else if (panel) {
      this.panel = panel;
      this.host.dataset.currentPanel = panel;
      for (const item of this.host.querySelectorAll<HTMLElement>('[data-panel]')) {
        item.setAttribute('aria-pressed', String(item === button));
      }
    } else if (period === 'week' || period === 'month' || period === 'year') {
      this.period = period;
      this.renderTrend(this.model);
      this.host.querySelector<HTMLElement>(`[data-period="${period}"]`)?.focus({ preventScroll: true });
    } else if (label || score !== undefined) {
      const year = String(this.model.year).padStart(4, '0');
      const from = `${year}-01-01`;
      const to = `${year}-12-31`;
      this.onFilter({
        ...this.filter,
        from: this.filter.from && this.filter.from > from ? this.filter.from : from,
        to: this.filter.to && this.filter.to < to ? this.filter.to : to,
        ...label ? { moodLabel: label } : { moodScore: Number(score) },
      });
    }
  };

  private readonly keydown = (event: KeyboardEvent): void => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-date]');
    if (!button || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      button.click();
      return;
    }
    const step = DAY_STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    const cells = Array.from(this.host.querySelectorAll<HTMLButtonElement>('button[data-date]'));
    const next = cells[cells.indexOf(button) + step];
    if (!next) return;
    button.tabIndex = -1;
    next.tabIndex = 0;
    next.focus();
  };

  private readonly showDay = (event: Event): void => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-date]');
    const tip = this.host.querySelector<HTMLElement>('[role="tooltip"]');
    if (!button || !tip || !tip.parentElement) return;
    const grid = tip.parentElement.getBoundingClientRect();
    const rect = button.getBoundingClientRect();
    tip.textContent = button.getAttribute('aria-label');
    tip.hidden = false;
    const left = Math.min(grid.width - tip.offsetWidth, rect.left + rect.width / 2 - grid.left - tip.offsetWidth / 2);
    tip.style.setProperty('--insight-left', `${Math.max(0, left)}px`);
    tip.style.setProperty('--insight-top', `${rect.top - grid.top}px`);
  };

  private readonly hideDay = (): void => {
    const tip = this.host.querySelector<HTMLElement>('[role="tooltip"]');
    if (tip) tip.hidden = true;
  };

  private get locale(): string {
    return LOCALE_TAGS[getDisplayLanguage(this.plugin.settings)];
  }

  private text(key: string): string {
    return t(this.plugin.settings, key);
  }

  private renderCalendar(model: Pick<JournalInsights, 'year' | 'days'>): void {
    this.calendar = model;
    this.byDate.clear();
    for (const day of model.days) {
      if (day.entry) this.byDate.set(day.date, day.entry);
    }
    const calendar = this.host.querySelector<HTMLElement>('.dayline-insights-calendar');
    if (!calendar) return;
    calendar.empty();
    const { settings, capabilities } = this.plugin;
    const touch = capabilities?.coarsePointer || capabilities?.isMobile || capabilities?.isTablet || capabilities?.isPhone;
    const heading = calendar.createDiv({ cls: 'dayline-insights-heading' });
    const expanded = this.month !== undefined;
    const title = this.month === undefined ? this.text('insightsYear') : formatCalendarMonth(model.year, this.month, settings);
    if (this.model) heading.createEl('h3', { text: title });
    else heading.createEl('strong', { text: expanded ? title : `${model.year} · ${title}` });
    if (expanded) {
      heading.createEl('button', { text: this.text('back'), attr: { type: 'button', 'data-month': '' } });
    } else {
      for (const [key, state] of [['insightsWritten', 'written'], ['insightsBlank', 'blank']]) {
        heading.createSpan({ cls: `dayline-insights-key is-${state}`, text: this.text(key) });
      }
    }
    const grid = calendar.createDiv({ cls: 'dayline-insights-months' });
    grid.classList.toggle('is-expanded', expanded);
    const tip = grid.createDiv({ cls: 'dayline-insights-tip', attr: { role: 'tooltip' } });
    tip.hidden = true;
    const monthFormat = new Intl.DateTimeFormat(this.locale, { month: 'short', timeZone: 'UTC' });
    const first = model.days.find(day => day.entry && (!expanded || Number(day.date.slice(5, 7)) === this.month));
    const focusDate = first?.date ?? model.days.find(day => !expanded || Number(day.date.slice(5, 7)) === this.month)?.date;
    let cells: HTMLElement | undefined;
    for (const { date, entry } of model.days) {
      const month = Number(date.slice(5, 7));
      if (expanded && month !== this.month) continue;
      if (date.endsWith('-01')) {
        const group = touch && !expanded
          ? grid.createEl('button', { cls: 'dayline-insights-month', attr: { type: 'button', 'data-month': month, 'aria-label': formatCalendarMonth(model.year, month, settings) } })
          : grid.createDiv({ cls: 'dayline-insights-month' });
        if (!expanded) group.createSpan({ text: monthFormat.format(new Date(`${date}T12:00:00Z`)) });
        cells = group.createSpan({ cls: 'dayline-insights-days' });
        const offset = getCalendarGridOffset(model.year, month - 1, settings);
        for (let index = 0; index < offset; index++) cells.createSpan({ cls: 'dayline-insights-pad' });
      }
      if (!cells) continue;
      const mood = entry?.mood;
      const state = mood ? `mood-${mood.score}` : entry ? 'is-written' : 'is-blank';
      const cls = `dayline-insights-day ${state}`;
      if (touch && !expanded) {
        cells.createSpan({ cls, attr: { 'aria-hidden': 'true', 'data-date': date } });
        continue;
      }
      const level = mood ? `${moodLabel(settings, mood.score)} (${mood.score})` : this.text(entry ? 'insightsWritten' : 'insightsBlank');
      const labels = mood?.labels.map(id => feelingLabel(settings, id)).join(', ');
      const name = [formatMemoryDate(date, settings), level, labels, entry?.title || entry?.path].filter(Boolean).join(' · ');
      cells.createEl('button', {
        cls, text: expanded ? String(Number(date.slice(8))) : '',
        attr: { type: 'button', 'data-date': date, 'aria-label': name, 'aria-disabled': String(!entry),
          tabindex: date === focusDate ? 0 : -1 },
      });
    }
  }

  private renderDistribution(model: JournalInsights, section: HTMLElement): void {
    const distribution = model.stats.moodDistribution;
    const total = Object.values(distribution).reduce((sum, count) => sum + count, 0);
    const heading = section.createDiv({ cls: 'dayline-insights-heading' });
    heading.createEl('h3', { text: this.text('insightsDistribution') });
    if (!total) {
      section.createDiv({ cls: 'dayline-insights-empty', text: this.text('noMood') });
      return;
    }
    heading.createSpan({ text: `${this.text('insightsFrequency')} ${total}` });
    const bar = section.createDiv({ cls: 'dayline-insights-bar', attr: { 'aria-hidden': 'true' } });
    const legend = section.createDiv({ cls: 'dayline-insights-legend' });
    const percent = new Intl.NumberFormat(this.locale, { style: 'percent', maximumFractionDigits: 1 });
    for (const { score, labelKey } of MOOD_LEVELS) {
      const count = distribution[String(score)] ?? 0;
      if (count) {
        const segment = bar.createSpan({ cls: `mood-${score}` });
        segment.style.setProperty('--insight-count', String(count));
      }
      const button = legend.createEl('button', { attr: { type: 'button', 'data-score': score } });
      button.createSpan({ cls: `dayline-insights-key mood-${score}`, text: this.text(labelKey) });
      button.createEl('strong', { text: percent.format(count / total) });
    }
  }

  private renderLabels(model: JournalInsights, section: HTMLElement): void {
    const heading = section.createDiv({ cls: 'dayline-insights-heading' });
    heading.createEl('h3', { text: this.text('insightsLabels') });
    if (!model.labels.length) {
      section.createDiv({ cls: 'dayline-insights-empty', text: this.text('insightsNoLabels') });
      return;
    }
    heading.createSpan({ text: `${this.text('insightsFrequency')} / ${this.text('moodAverage')}` });
    const score = new Intl.NumberFormat(this.locale, { signDisplay: 'exceptZero', minimumFractionDigits: 1, maximumFractionDigits: 1 });
    for (const { label, count, averageScore } of model.labels.slice(0, 8)) {
      const value = averageScore ?? 0;
      const row = section.createEl('button', { cls: `dayline-insights-label mood-${Math.round(value)}`, attr: { type: 'button', 'data-label': label } });
      row.createSpan({ cls: 'dayline-insights-key', text: feelingLabel(this.plugin.settings, label) });
      const meter = row.createSpan({ cls: 'dayline-insights-meter', attr: { 'aria-hidden': 'true' } });
      meter.style.setProperty('--insight-value', `${Math.abs(value) * 25}%`);
      meter.classList.toggle('is-negative', value < 0);
      row.createSpan({ text: String(count) });
      row.createEl('strong', { text: averageScore === null ? '—' : score.format(averageScore) });
    }
  }

  private renderTrend(model: JournalInsights): void {
    const trend = this.host.querySelector<HTMLElement>('.dayline-insights-trend');
    if (!trend) return;
    trend.empty();
    const heading = trend.createDiv({ cls: 'dayline-insights-heading' });
    heading.createEl('h3', { text: this.text('insightsTrend') });
    const periods = heading.createDiv({ cls: 'dayline-insights-periods' });
    for (const [period, key] of PERIODS) {
      periods.createEl('button', { text: this.text(key), attr: { type: 'button', 'data-period': period, 'aria-pressed': String(period === this.period) } });
    }
    const reports = model.periods[this.period];
    const peak = reports.reduce((max, report) => Math.max(max, report.recordCount), 0);
    if (!peak) {
      trend.createDiv({ cls: 'dayline-insights-empty', text: this.text('noMood') });
      return;
    }
    const legend = trend.createDiv({ cls: 'dayline-insights-series' });
    legend.createSpan({ text: this.text('moodAverage') });
    legend.createSpan({ text: this.text('insightsFrequency') });
    if (this.period === 'year') legend.createSpan({ text: this.text('insightsAllYears') });
    const chart = trend.createDiv({ cls: 'dayline-insights-chart' });
    const left = chart.createDiv({ cls: 'dayline-insights-axis' });
    for (const score of ['+2', '0', '−2']) left.createSpan({ text: score });
    const plot = chart.createDiv({ cls: 'dayline-insights-plot' });
    const right = chart.createDiv({ cls: 'dayline-insights-axis' });
    for (const count of [peak, 0]) right.createSpan({ text: String(count) });
    // Stretch the data coordinates, but keep marker radii in the outer SVG's CSS pixels.
    const chartWidth = 480;
    const chartHeight = 150;
    const inset = 5;
    const viewport = plot.createSvg('svg', { attr: { role: 'img', 'aria-label': this.text('insightsTrend') } });
    const graph = viewport.createSvg('svg', { attr: { viewBox: `0 -${inset} ${chartWidth} ${chartHeight}`, preserveAspectRatio: 'none' } });
    for (const height of [0, 70, 140]) graph.createSvg('line', { attr: { x1: 0, x2: chartWidth, y1: height, y2: height } });
    const step = chartWidth / reports.length;
    const width = Math.min(24, step * 0.53);
    const month = new Intl.DateTimeFormat(this.locale, { month: 'short', timeZone: 'UTC' });
    const date = new Intl.DateTimeFormat(this.locale, { month: 'numeric', day: 'numeric', timeZone: 'UTC' });
    const ticks = plot.createDiv({ cls: 'dayline-insights-ticks' });
    // Keep each tick centered on its bucket, including the last recorded month.
    const last = reports.length - 1;
    const tickCount = Math.min(6, reports.length);
    const tickIndices = new Set<number>();
    for (let tick = 0; tick < tickCount; tick++) {
      tickIndices.add(Math.round(tick * last / Math.max(1, tickCount - 1)));
    }
    const bars = graph.createSvg('g');
    const path = graph.createSvg('path');
    const dots = viewport.createSvg('g', { cls: `dayline-insights-dots-${this.period}` });
    let line = '';
    for (const [index, report] of reports.entries()) {
      const stamp = new Date(`${report.startDate}T12:00:00Z`);
      const key = this.period === 'year' ? report.key : this.period === 'week' ? date.format(stamp) : month.format(stamp);
      const center = step * (index + 0.5);
      const x = `${center / chartWidth * 100}%`;
      if (tickIndices.has(index)) {
        const tick = ticks.createSpan({ text: key });
        tick.style.setProperty('--insight-tick', x);
      }
      if (report.averageScore === null) continue;
      const height = 140 * report.recordCount / peak;
      const top = 70 - report.averageScore * 35;
      const title = `${report.key} · ${this.text('moodAverage')} ${report.averageScore} · ${this.text('insightsFrequency')} ${report.recordCount}`;
      const bar = bars.createSvg('rect', { attr: { x: center - width / 2, y: 140 - height, width, height, rx: 2 } });
      bar.createSvg('title').textContent = title;
      line += `${reports[index - 1]?.recordCount ? 'L' : 'M'}${center} ${top} `;
      const y = `${(top + inset) / chartHeight * 100}%`;
      const dot = dots.createSvg('circle', { attr: { cx: x, cy: y, r: this.period === 'week' ? 2 : 3 } });
      dot.createSvg('title').textContent = title;
    }
    path.setAttribute('d', line);
  }

  private paint(model: JournalInsights): void {
    this.menu?.hide();
    const { host, filter } = this;
    host.empty();
    host.dataset.currentPanel = this.panel;
    const row = host.createDiv({ cls: 'dayline-insights-heading' });
    const views = row.createDiv({ cls: 'dayline-insights-views' });
    for (const key of ['journalInsights', 'annualReview'] as const) {
      const annual = key === 'annualReview';
      const button = views.createEl('button', {
        text: this.text(key),
        attr: { type: 'button', 'data-view': key, 'aria-pressed': String(this.annualReview === annual) },
      });
      button.onclick = () => {
        if (this.annualReview === annual) return;
        this.annualReview = annual;
        this.paint(model);
        host.querySelector<HTMLElement>('.dayline-insights-views [aria-pressed="true"]')?.focus({ preventScroll: true });
      };
    }
    const filtered = filter.query?.trim() || filter.from || filter.to || filter.sourceId || filter.moodScore !== undefined
      || filter.moodLabel || filter.favoriteOnly || (filter.media && filter.media !== 'all') || filter.location || filter.tag;
    const scope = this.text(filtered ? 'insightsFiltered' : 'insightsAll');
    if (filtered) row.createSpan({ cls: 'dayline-insights-scope', text: scope });
    this.renderYear(model);
    if (this.annualReview) {
      const review = buildAnnualReview(model, this.entries, this.plugin.settings, scope);
      if (review.memories.length) {
        const more = row.createEl('button', {
          cls: 'dayline-review-more',
          attr: { type: 'button', 'aria-label': this.text('moreActions'), 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
        });
        setIcon(more, 'more-horizontal');
        more.onclick = () => {
          const menu = new Menu();
          menu.addItem(item => item.setIcon('file-plus-2').setTitle(this.text('createAnnualReport'))
            .onClick(() => exportReport(this.plugin, review, more)));
          this.showMenu(more, menu, 'end');
        };
      }
      renderAnnualReview(host, this.plugin, review, this.onOpen, section => this.renderDistribution(model, section));
      return;
    }
    const panels = host.createDiv({ cls: 'dayline-insights-panels' });
    for (const [panel, key] of PANELS) {
      panels.createEl('button', { text: this.text(key), attr: { type: 'button', 'data-panel': panel, 'aria-pressed': String(panel === this.panel) } });
    }
    const stats = host.createDiv({ cls: 'dayline-insights-stats' });
    const metrics = [
      ['insightsDays', model.summary.recordedDays], ['insightsEntries', model.summary.entries],
      ['favorite', model.summary.favoriteCount], ['currentStreak', model.stats.currentStreak], ['longestStreak', model.stats.longestStreak],
    ] as const;
    for (const [key, count] of metrics) {
      const item = stats.createDiv();
      item.createEl('strong', { text: String(count) });
      item.createSpan({ text: this.text(key) });
    }
    if (!model.summary.entries) host.createDiv({ cls: 'dayline-insights-empty', text: this.text('insightsEmpty') });
    const grid = host.createDiv({ cls: 'dayline-insights-content' });
    grid.createDiv({ cls: 'dayline-insights-trend' });
    this.renderTrend(model);
    this.renderDistribution(model, grid.createDiv({ cls: 'dayline-insights-distribution' }));
    grid.createDiv({ cls: 'dayline-insights-calendar' });
    this.renderCalendar(model);
    this.renderLabels(model, grid.createDiv({ cls: 'dayline-insights-labels' }));
  }
}

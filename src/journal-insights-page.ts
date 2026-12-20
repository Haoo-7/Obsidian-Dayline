import { ItemView, Notice, type WorkspaceLeaf } from 'obsidian';
import type DaylinePlugin from './plugin';
import { JournalInsightsView } from './journal-insights-view';
import type { JournalEntry, JournalFilter } from './types';
import { startJournalIndexLoad } from './journal-index';
import { t } from './i18n';

export const JOURNAL_INSIGHTS_VIEW = 'journal-insights-view';

export class JournalInsightsPage extends ItemView {
  private readonly plugin: DaylinePlugin;
  private panel: JournalInsightsView | null = null;
  private unsubscribe: (() => void) | null = null;
  private filter: JournalFilter = {};
  private closed = false;

  constructor(leaf: WorkspaceLeaf, plugin: DaylinePlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return JOURNAL_INSIGHTS_VIEW;
  }

  getDisplayText(): string {
    return t(this.plugin.settings, 'journalInsights');
  }

  getIcon(): string {
    return 'chart-line';
  }

  setFilter(filter: JournalFilter = {}, annualReview = false): void {
    this.panel?.setAnnualReview(annualReview);
    this.contentEl.scrollTop = 0;
    this.filter = { ...filter };
    if (!this.closed) this.render();
  }

  refresh(): void {
    this.render();
  }

  async onOpen(): Promise<void> {
    this.closed = false;
    this.containerEl.addClass('dayline-journal-insights-page');
    this.contentEl.empty();
    this.contentEl.addClass('dayline-journal-insights-page-content');
    const host = this.contentEl.createDiv({ cls: 'dayline-journal-insights dayline-journal-insights-page-panel is-standalone' });
    this.panel = new JournalInsightsView(
      host,
      this.plugin,
      (filter) => this.openFilteredTimeline(filter),
      (entry) => this.openEntry(entry),
    );
    this.unsubscribe = this.plugin.journalIndex.subscribe(() => this.render());
    this.render();
    startJournalIndexLoad(
      () => this.plugin.ensureJournalIndexReady(),
      () => this.render(),
      (error) => {
        if (this.closed) return;
        const message = error instanceof Error ? error.message : String(error);
        this.contentEl.empty();
        this.contentEl.createDiv({
          cls: 'journal-index-loading journal-index-load-error',
          text: t(this.plugin.settings, 'journalIndexLoadFailed', { error: message }),
        });
      },
    );
  }

  async onClose(): Promise<void> {
    this.closed = true;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.panel?.destroy();
    this.panel = null;
    this.contentEl.removeClass('dayline-journal-insights-page-content');
    this.containerEl.removeClass('dayline-journal-insights-page');
  }

  private render(): void {
    if (this.closed || !this.panel) return;
    if (!this.plugin.journalIndex.isReady) {
      this.panel.hide();
      if (!this.contentEl.querySelector('.journal-index-loading')) {
        this.contentEl.createDiv({ cls: 'journal-index-loading', text: t(this.plugin.settings, 'journalIndexLoading') });
      }
      return;
    }
    this.contentEl.querySelector('.journal-index-loading')?.remove();
    const entries = this.plugin.journalIndex.filter(this.filter);
    this.panel.update(entries, this.filter);
  }

  private openEntry(entry: JournalEntry): void {
    void this.plugin.openJournalPath(entry.path).catch((error: unknown) => {
      new Notice(t(this.plugin.settings, 'openNoteFailed', { error: String(error) }));
    });
  }

  private openFilteredTimeline(filter: JournalFilter): void {
    void this.plugin.openTimelineWithFilter(filter);
  }
}

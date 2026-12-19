import { MarkdownRenderChild, Notice, parseYaml } from 'obsidian';
import type DaylinePlugin from './plugin';
import { getTodayDate } from './date-utils';
import { formatMemoryDate, getDisplayLanguage, t } from './i18n';
import { JournalInsightsView } from './journal-insights-view';
import { calculateJournalStreakSummary } from './journal-stats';
import { localize } from './locale';
import { OnThisDayProvider, type OnThisDayEntry } from './on-this-day';
import { PLUGIN_ID } from './plugin-identity';

const BLOCKS = ['dayline-stats', 'dayline-heatmap', 'dayline-on-this-day'] as const;
type Block = typeof BLOCKS[number];

interface Options {
  year?: number;
  limit: number;
  showCover: boolean;
}

function readOptions(source: string, block: Block): Options {
  const parsed: unknown = parseYaml(source);
  const values = parsed ?? {};
  const allowed = {
    'dayline-stats': [],
    'dayline-heatmap': ['year'],
    'dayline-on-this-day': ['limit', 'showCover'],
  } as const;
  const keys: readonly string[] = allowed[block];
  if (typeof values !== 'object' || Array.isArray(values) || Object.keys(values).some(key => !keys.includes(key))) {
    throw new Error(keys.length ? `${block} · ${keys.join(', ')}` : block);
  }
  const { year, limit = 3, showCover = true } = values as Record<string, unknown>;
  if (year !== undefined && (typeof year !== 'number' || !Number.isInteger(year) || year < 1000 || year > 9999)) {
    throw new Error('year: 1000–9999');
  }
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1) throw new Error('limit ≥ 1');
  if (typeof showCover !== 'boolean') throw new Error('showCover: true | false');
  return { year, limit, showCover };
}

function renderStats(host: HTMLElement, plugin: DaylinePlugin): void {
  const entries = plugin.journalIndex.getEntries();
  const stats = calculateJournalStreakSummary(entries, new Date(), plugin.settings);
  const days = (count: number) => t(plugin.settings, 'monthWrittenValue', { count });
  const metrics = [
    ['insightsEntries', String(entries.length)],
    ['monthWrittenLabel', days(stats.monthRecordedDays)],
    ['currentStreak', days(stats.currentStreak)],
    ['longestStreak', days(stats.longestStreak)],
  ] as const;
  host.empty();
  const row = host.createDiv({ cls: 'dayline-insights-stats' });
  for (const [label, value] of metrics) {
    const item = row.createDiv();
    item.createEl('strong', { text: value });
    item.createSpan({ text: t(plugin.settings, label) });
  }
}

function openEntry(plugin: DaylinePlugin, path: string): void {
  void plugin.openJournalPath(path).catch((error: unknown) => {
    new Notice(t(plugin.settings, 'openNoteFailed', { error: String(error) }));
  });
}

function renderMemories(host: HTMLElement, plugin: DaylinePlugin, memories: OnThisDayEntry[], options: Options): void {
  host.empty();
  const language = getDisplayLanguage(plugin.settings);
  host.createEl('strong', { text: localize(language, 'otd_title') });
  if (!memories.length) host.createDiv({ cls: 'dayline-insights-empty', text: localize(language, 'otd_noMemories') });
  for (const memory of memories.slice(0, options.limit)) {
    const row = host.createEl('button', { cls: 'dayline-block-memory', attr: { type: 'button' } });
    row.addEventListener('click', () => openEntry(plugin, memory.path));
    const text = row.createSpan();
    text.createSpan({ cls: 'dayline-block-date', text: formatMemoryDate(memory.dateStr, plugin.settings) });
    if (memory.title) text.createEl('strong', { text: memory.title });
    if (memory.excerpt) text.createSpan({ cls: 'dayline-block-excerpt', text: memory.excerpt });
    if (!options.showCover) continue;
    const cover = plugin.journalIndex.getEntry(memory.path)?.cover;
    const links = cover && plugin.thumbnailService.isImageLink(cover) ? [cover, ...memory.images] : memory.images;
    if (!links.length) continue;
    void plugin.thumbnailService.loadFirst(links, memory.path).then(result => {
      if (result && host.contains(row)) row.createEl('img', { attr: { src: result.url, alt: '', loading: 'lazy' } });
    }).catch(() => undefined);
  }
}

/** Share one index subscription and day rollover check across all open Markdown views. */
export function registerJournalBlocks(plugin: DaylinePlugin): () => void {
  const active = new Map<MarkdownRenderChild, () => Promise<void>>();
  const today = () => getTodayDate(plugin.settings.weatherTimezone);
  let date: string;
  let interval: number;
  let unsubscribe: () => void;
  const refresh = () => {
    if (!active.size) return;
    date = today();
    for (const render of active.values()) void render();
  };
  plugin.register(() => {
    for (const child of active.keys()) child.unload();
  });

  for (const block of BLOCKS) {
    // Keep the side-by-side tablet build out of the release plugin's code fences.
    const language = PLUGIN_ID === 'dayline-journal' ? block : block.replace('dayline', PLUGIN_ID);
    plugin.registerMarkdownCodeBlockProcessor(language, (source, el, context) => {
      const host = el.createDiv({ cls: 'dayline-block' });
      let options: Options;
      try {
        options = readOptions(source, block);
      } catch (error) {
        host.createEl('code', { text: error instanceof Error ? error.message : String(error) });
        return;
      }

      const child = new MarkdownRenderChild(host);
      let calendar: JournalInsightsView | undefined;
      let revision = 0;
      const render = async () => {
        const version = ++revision;
        try {
          if (!plugin.journalIndex.isReady) {
            host.setText(t(plugin.settings, 'journalIndexLoading'));
            await plugin.ensureJournalIndexReady();
            if (version !== revision) return;
          }
          if (block === 'dayline-stats') {
            renderStats(host, plugin);
          } else if (block === 'dayline-heatmap') {
            const year = options.year ?? Number(date.slice(0, 4));
            const entries = plugin.journalIndex.getEntriesInDateRange(`${year}-01-01`, `${year}-12-31`);
            host.addClass('dayline-journal-insights');
            calendar ??= new JournalInsightsView(host, plugin, () => {}, entry => openEntry(plugin, entry.path));
            calendar.updateCalendar(entries, year);
          } else {
            const [, month, day] = date.split('-').map(Number);
            const memories = await new OnThisDayProvider(plugin).getEntries(month, day);
            if (version === revision) renderMemories(host, plugin, memories, options);
          }
        } catch (error) {
          if (version === revision) host.setText(t(plugin.settings, 'journalIndexLoadFailed', { error: String(error) }));
        }
      };

      if (!active.size) {
        date = today();
        unsubscribe = plugin.journalIndex.subscribe(refresh);
        interval = window.setInterval(() => {
          if (date !== today()) refresh();
        }, 60_000);
      }
      active.set(child, render);
      child.register(() => {
        revision++;
        calendar?.destroy();
        host.empty();
        active.delete(child);
        if (!active.size) {
          unsubscribe();
          window.clearInterval(interval);
        }
      });
      context.addChild(child);
      void render();
    });
  }
  return refresh;
}

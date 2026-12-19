import { Notice, TFile, type App } from 'obsidian';
import { formatCalendarMonth, formatMemoryDate, t, type LanguageSettings } from './i18n';
import { EXPORT_FOLDER, saveDaylineExport } from './journal-export';
import { buildGalleryModel } from './journal-gallery';
import type { JournalInsights } from './journal-insights';
import { MOOD_LEVELS } from './mood';
import type DaylinePlugin from './plugin';
import type { JournalEntry, MediaAttachment } from './types';

interface Memory {
  month: string;
  counts: string;
  entry: JournalEntry;
  photo?: MediaAttachment;
}

export interface AnnualReview {
  year: number;
  scope: string;
  metrics: Array<[string, number]>;
  moods: string[];
  memories: Memory[];
}

export function buildAnnualReview(
  insights: JournalInsights,
  entries: JournalEntry[],
  settings: LanguageSettings,
  scope: string,
): AnnualReview {
  const { year, summary, stats } = insights;
  const selected = entries.filter(entry => entry.date.startsWith(summary.key + '-'));
  const gallery = buildGalleryModel(selected);
  const covers = new Map(gallery.years[0]?.months.map(album => [album.monthKey, album.coverPhoto]));
  // Months without photos still have a story. Prefer a favorite, then the latest note.
  const notes = new Map<string, JournalEntry>();
  for (const entry of selected) {
    const key = entry.date.slice(0, 7);
    const previous = notes.get(key);
    if (!previous || (entry.favorite !== previous.favorite ? entry.favorite : entry.date > previous.date)) {
      notes.set(key, entry);
    }
  }
  const memories: Memory[] = [];
  for (const month of stats.monthly) {
    const cover = covers.get(month.key);
    const entry = cover?.origin ?? notes.get(month.key);
    if (!entry) continue;
    memories.push({
      month: formatCalendarMonth(year, Number(month.key.slice(5)), settings),
      counts: `${t(settings, 'insightsDays')} ${month.recordedDays} · ${t(settings, 'insightsEntries')} ${month.entries}`,
      entry,
      photo: cover?.attachment,
    });
  }
  const moods: string[] = [];
  for (const { score, labelKey } of MOOD_LEVELS) {
    const count = stats.moodDistribution[String(score)];
    if (count) moods.push(`${t(settings, labelKey)} × ${count}`);
  }
  return {
    year, scope, memories, moods,
    metrics: [
      [t(settings, 'insightsEntries'), summary.entries],
      [t(settings, 'insightsDays'), summary.recordedDays],
      [t(settings, 'longestStreak'), stats.longestStreak],
      [t(settings, 'favorite'), summary.favoriteCount],
      [t(settings, 'reviewPhotos'), gallery.totalPhotos],
    ],
  };
}

export function annualMarkdown(app: App, review: AnnualReview, settings: LanguageSettings): string {
  // Relative links must start in the report folder, even when a suffix is added.
  const sourcePath = `${EXPORT_FOLDER}/Dayline ${review.year}.md`;
  const lines = [
    `# ${review.year} · ${t(settings, 'annualReview')}`, '', review.scope, '',
    ...review.metrics.map(([label, value]) => `- ${label} · ${value}`),
    '', `## ${t(settings, 'insightsDistribution')}`, '',
    review.moods.join(' · ') || t(settings, 'noMood'),
    '', `## ${t(settings, 'monthlyMemories')}`,
  ];
  for (const { month, counts, entry, photo } of review.memories) {
    const file = app.vault.getAbstractFileByPath(entry.path);
    if (!(file instanceof TFile)) throw new Error(entry.path);
    const title = entry.title.replace(/[\r\n[\]|]/gu, ' ').trim();
    const link = app.fileManager.generateMarkdownLink(file, sourcePath, '', title || undefined);
    lines.push('', `### ${month}`, '', counts, '', `${entry.date} · ${link}`);
    if (photo && !photo.external) {
      const image = app.metadataCache.getFirstLinkpathDest(photo.normalizedLink, entry.path);
      if (image) {
        const embed = app.fileManager.generateMarkdownLink(image, sourcePath);
        lines.push('', embed.startsWith('!') ? embed : '!' + embed);
      }
    }
  }
  lines.push('', `## ${t(settings, 'reviewPrompt')}`, '', '');
  return lines.join('\n');
}

async function exportReport(plugin: DaylinePlugin, review: AnnualReview, button: HTMLButtonElement): Promise<void> {
  button.disabled = true;
  let path: string | undefined;
  try {
    const markdown = annualMarkdown(plugin.app, review, plugin.settings);
    path = await saveDaylineExport(plugin.app, markdown, `Dayline ${review.year}.md`);
    await plugin.openJournalPath(path);
  } catch (error) {
    new Notice(path ? t(plugin.settings, 'openNoteFailed', { error: path })
      : `${t(plugin.settings, 'journalActionFailed')} · ${String(error)}`);
  } finally {
    button.disabled = false;
  }
}

export function renderAnnualReview(
  host: HTMLElement,
  plugin: DaylinePlugin,
  review: AnnualReview,
  onOpen: (entry: JournalEntry) => void,
  renderMood: (section: HTMLElement) => void,
): void {
  const { settings } = plugin;
  const heading = host.createDiv({ cls: 'dayline-insights-heading dayline-review-heading' });
  heading.createEl('h2', { text: `${review.year} · ${t(settings, 'annualReview')}` });
  if (!review.memories.length) {
    host.createDiv({ cls: 'dayline-insights-empty', text: t(settings, 'insightsEmpty') });
    return;
  }
  const save = heading.createEl('button', {
    cls: 'mod-cta dayline-review-save', text: t(settings, 'createAnnualReport'), attr: { type: 'button' },
  });
  save.onclick = () => void exportReport(plugin, review, save);
  const stats = host.createDiv({ cls: 'dayline-insights-stats' });
  for (const [label, value] of review.metrics) {
    const item = stats.createDiv();
    item.createEl('strong', { text: String(value) });
    item.createSpan({ text: label });
  }
  renderMood(host.createDiv({ cls: 'dayline-review-moods' }));
  host.createDiv({ cls: 'dayline-insights-heading' }).createEl('h3', { text: t(settings, 'monthlyMemories') });
  const grid = host.createDiv({ cls: 'dayline-review-months' });
  for (const { month, entry, counts, photo } of review.memories) {
    const card = grid.createEl('button', {
      cls: 'dayline-review-memory', attr: { type: 'button', title: t(settings, 'openOriginalJournal') },
    });
    card.onclick = () => onOpen(entry);
    card.createEl('strong', { text: month });
    card.createSpan({ text: counts });
    const body = card.createSpan({ cls: 'dayline-review-story' });
    const title = entry.title && entry.title !== entry.date ? entry.title : '';
    body.createEl('strong', { text: title || formatMemoryDate(entry.date, settings) });
    if (entry.excerpt) body.createSpan({ text: entry.excerpt });
    if (title) card.createSpan({ text: entry.date });
    if (!photo) continue;
    void plugin.thumbnailService.load(photo.normalizedLink, entry.path).then(result => {
      if (!result || !host.contains(card)) return;
      const image = body.createEl('img', { attr: { alt: '', loading: 'lazy' } });
      image.onerror = () => image.remove();
      image.src = result.url;
    }).catch(() => undefined);
  }
}

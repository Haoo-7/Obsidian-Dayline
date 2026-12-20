import { Notice, TFile, type App } from 'obsidian';
import { formatJournalDate, getDisplayLanguage, LOCALE_TAGS, t, type LanguageSettings } from './i18n';
import { isGenericJournalTitle } from './excerpt';
import { displayedTimelineTitle } from './journal-timeline-display';
import { EXPORT_FOLDER, saveDaylineExport } from './journal-export';
import { buildGalleryModel, type GalleryMonthAlbum } from './journal-gallery';
import type { JournalInsights } from './journal-insights';
import { MOOD_LEVELS } from './mood';
import type DaylinePlugin from './plugin';
import type { JournalEntry, MediaAttachment } from './types';

interface Memory {
  month: string;
  entryCount: string;
  recordedDays: number;
  entry: JournalEntry;
  photo?: MediaAttachment;
  album?: GalleryMonthAlbum;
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
  const albums = new Map(gallery.years[0]?.months.map(album => [album.monthKey, album]));
  const language = getDisplayLanguage(settings);
  const monthName = new Intl.DateTimeFormat(LOCALE_TAGS[language], {
    month: language === 'zh' || language === 'zh-tw' ? 'numeric' : 'long', timeZone: 'UTC',
  });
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
    const album = albums.get(month.key);
    const cover = album?.coverPhoto;
    const entry = cover?.origin ?? notes.get(month.key);
    if (!entry) continue;
    memories.push({
      month: monthName.format(new Date(month.key + '-01T12:00:00Z')),
      entryCount: t(settings, 'calendarEntryCount', { count: month.entries }),
      recordedDays: month.recordedDays,
      entry,
      album,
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
  for (const { month, recordedDays, entryCount, entry, photo } of review.memories) {
    const file = app.vault.getAbstractFileByPath(entry.path);
    if (!(file instanceof TFile)) throw new Error(entry.path);
    const title = entry.title.replace(/[\r\n[\]|]/gu, ' ').trim();
    const link = app.fileManager.generateMarkdownLink(file, sourcePath, '', title || undefined);
    const days = t(settings, 'monthWrittenValue', { count: recordedDays });
    lines.push('', `### ${month}`, '', `${days} · ${entryCount}`, '', `${entry.date} · ${link}`);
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

export async function exportReport(plugin: DaylinePlugin, review: AnnualReview, button: HTMLButtonElement): Promise<void> {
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

function renderStory(body: HTMLElement, entry: JournalEntry, settings: LanguageSettings): void {
  body.empty();
  const title = displayedTimelineTitle(entry, isGenericJournalTitle);
  const date = formatJournalDate(entry.date, settings);
  body.createEl('strong', { text: title || date });
  let excerpt = entry.excerpt.trim();
  if (excerpt === title) excerpt = '';
  else if (title && excerpt.startsWith(title + ' ')) excerpt = excerpt.slice(title.length).trimStart();
  if (excerpt) body.createSpan({ cls: 'dayline-review-excerpt', text: excerpt });
  if (title) body.createEl('time', { text: date, attr: { datetime: entry.date } });
}

// Keep the photo, text and click target together if the gallery cover has gone missing.
async function loadMemoryPhoto(
  plugin: DaylinePlugin,
  memory: Memory,
  body: HTMLElement,
  image: HTMLImageElement,
): Promise<void> {
  const album = memory.album;
  if (!album) return;
  const { coverPhoto, photos } = album;
  const card = image.parentElement;
  for (const photo of [coverPhoto, ...photos.filter(item => item !== coverPhoto)]) {
    if (!card?.isConnected) return;
    const result = await plugin.mediaService.loadCover(photo.attachment).catch(() => null);
    if (!card.isConnected) return;
    if (!result) continue;
    image.src = result.url;
    try {
      await image.decode();
    } catch {
      continue;
    }
    if (!card.isConnected) return;
    if (photo.origin !== memory.entry) renderStory(body, photo.origin, plugin.settings);
    memory.entry = photo.origin;
    memory.photo = photo.attachment;
    image.hidden = false;
    return;
  }
  image.remove();
}

export function renderAnnualReview(
  host: HTMLElement,
  plugin: DaylinePlugin,
  review: AnnualReview,
  onOpen: (entry: JournalEntry) => void,
  renderMood: (section: HTMLElement) => void,
): void {
  const { settings } = plugin;
  if (!review.memories.length) {
    host.createDiv({ cls: 'dayline-insights-empty', text: t(settings, 'insightsEmpty') });
    return;
  }
  const stats = host.createDiv({ cls: 'dayline-insights-stats' });
  for (const [label, value] of review.metrics) {
    const item = stats.createDiv();
    item.createEl('strong', { text: String(value) });
    item.createSpan({ text: label });
  }
  renderMood(host.createDiv({ cls: 'dayline-review-moods' }));
  host.createDiv({ cls: 'dayline-insights-heading' }).createEl('h3', { text: t(settings, 'monthlyMemories') });
  const grid = host.createDiv({ cls: 'dayline-review-months' });
  for (const memory of review.memories) {
    const card = grid.createEl('button', {
      cls: 'dayline-review-memory', attr: { type: 'button', title: t(settings, 'openOriginalJournal') },
    });
    card.onclick = () => onOpen(memory.entry);
    const heading = card.createSpan({ cls: 'dayline-review-month' });
    heading.createEl('strong', { text: memory.month });
    heading.createSpan({ text: memory.entryCount });
    const body = card.createSpan({ cls: 'dayline-review-story' });
    renderStory(body, memory.entry, settings);
    if (memory.photo) {
      const image = card.createEl('img', { attr: { alt: '' } });
      image.hidden = true;
      void loadMemoryPhoto(plugin, memory, body, image);
    }
  }
}

import { Modal, Notice, setIcon, type App } from 'obsidian';
import { formatMemoryDate, getDisplayLanguage, LOCALE_TAGS, t } from './i18n';
import { collectJournalPhotos } from './journal-gallery';
import { splitTitleFromBody } from './on-this-day';
import { extractExcerpt } from './excerpt';
import { getMoodColor } from './mood';
import type { MediaService } from './media-service';
import type { RandomMemoryDeck } from './random-memory';

interface MemoryActions {
  settings: Parameters<typeof t>[0];
  mediaService: MediaService;
  openJournalPath(path: string): Promise<unknown>;
}

export class RandomMemoryModal extends Modal {
  private revision = 0;

  constructor(app: App, private readonly plugin: MemoryActions, private readonly deck: RandomMemoryDeck, private readonly today: string, private readonly release: () => void) {
    super(app);
    this.scope.register([], 'r', () => { this.draw(); return false; });
    this.scope.register([], ' ', () => {
      this.draw();
      return false;
    });
  }

  onOpen(): void {
    this.modalEl.addClass('dayline-memory');
    this.titleEl.setText(t(this.plugin.settings, 'randomMemory'));
    const icon = this.titleEl.createSpan({ attr: { 'aria-hidden': 'true' } });
    setIcon(icon, 'dices');
    this.titleEl.prepend(icon);
    this.draw();
  }

  onClose(): void {
    this.revision++;
    this.contentEl.empty();
    this.release();
  }

  private draw(): void {
    const revision = ++this.revision;
    const entry = this.deck.next();
    const { settings, mediaService } = this.plugin;
    this.contentEl.empty();
    if (!entry) {
      this.contentEl.createEl('p', { text: t(settings, 'noRandomMemories') });
      return;
    }
    const card = this.contentEl.createDiv({ cls: 'dayline-memory-card' });
    const meta = card.createDiv({ cls: 'dayline-memory-meta' });
    const days = Math.round((Date.parse(this.today) - Date.parse(entry.date)) / 86400000);
    const unit = days >= 365 ? 'year' : days >= 30 ? 'month' : 'day';
    const relative = new Intl.RelativeTimeFormat(LOCALE_TAGS[getDisplayLanguage(settings)], { numeric: 'auto' });
    const amount = Math.floor(days / (unit === 'year' ? 365 : unit === 'month' ? 30 : 1));
    if (entry.mood) meta.createSpan({ cls: 'dayline-memory-mood' }).style.backgroundColor = getMoodColor(entry.mood.score);
    meta.createEl('time', { text: formatMemoryDate(entry.date, settings), attr: { datetime: entry.date } });
    meta.createSpan({ text: relative.format(-amount, unit) });
    const photos = collectJournalPhotos(entry);
    if (photos.length) {
      const image = card.createEl('img', { cls: 'dayline-memory-cover', attr: { alt: '' } });
      image.onerror = () => image.remove();
      void mediaService.loadFirstCover(photos.map(item => item.attachment), photos.find(item => item.isCover)?.attachment)
        .then((cover) => {
          if (revision !== this.revision) return;
          if (cover?.url) image.src = cover.url;
          else image.remove();
        }).catch(() => { if (revision === this.revision) image.remove(); });
    }
    const { title, body } = splitTitleFromBody(entry.searchText ?? entry.excerpt, entry.title, entry.date, entry.explicitTitle);
    const excerpt = extractExcerpt(body);
    if (title) card.createEl('h3', { text: title });
    if (excerpt) card.createEl('p', { text: excerpt });
    const actions = this.contentEl.createDiv({ cls: 'dayline-modal-actions' });
    const next = actions.createEl('button', { type: 'button' });
    setIcon(next.createSpan(), 'shuffle');
    next.createSpan({ text: t(settings, 'nextMemory') });
    next.onclick = () => { this.draw(); this.contentEl.querySelector<HTMLButtonElement>('.dayline-modal-actions button')?.focus(); };
    const open = actions.createEl('button', { cls: 'mod-cta', type: 'button' });
    setIcon(open.createSpan(), 'book-open');
    open.createSpan({ text: t(settings, 'openOriginalJournal') });
    open.onclick = () => {
      this.close();
      void this.plugin.openJournalPath(entry.path).catch(() => new Notice(t(settings, 'journalActionFailed')));
    };
  }
}

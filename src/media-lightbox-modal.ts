import { Modal, Notice, setIcon, type App, type TFile } from 'obsidian';
import type { GalleryPhotoItem } from './journal-gallery';
import { formatMemoryDate, getDisplayLanguage, t } from './i18n';
import { localize } from './locale';
import { formatMediaMetadataForDisplay, type MediaService } from './media-service';

export interface JournalPhotoSnapshot {
  readonly attachment: GalleryPhotoItem['attachment'];
  readonly standaloneCover?: string;
  readonly target: { readonly file: TFile; readonly path: string; readonly ctime: number } | null;
}

interface LightboxActions {
  settings: Parameters<typeof t>[0] & { showExif?: boolean; exifReverseGeocode?: boolean };
  mediaService: MediaService;
  captureJournalPhoto(path: string, attachment: GalleryPhotoItem['attachment'], origin: GalleryPhotoItem['origin']): JournalPhotoSnapshot;
  toggleJournalFavorite(path: string, origin: GalleryPhotoItem['origin'], snapshot: JournalPhotoSnapshot): Promise<boolean>;
  setJournalCover(path: string, link: string, origin: GalleryPhotoItem['origin'], snapshot: JournalPhotoSnapshot): Promise<void>;
  openJournalPath(path: string): Promise<unknown>;
}

export class MediaLightboxModal extends Modal {
  private readonly snapshots = new WeakMap<GalleryPhotoItem, JournalPhotoSnapshot>();
  private revision = 0;
  private position: number;
  private touchStart?: Touch;
  private saving = false;
  private candidate?: HTMLImageElement;

  constructor(app: App, private readonly plugin: LightboxActions, private readonly photos: GalleryPhotoItem[], initialIndex = 0, private readonly release?: () => void) {
    super(app);
    this.photos = photos.map((photo) => ({ ...photo }));
    this.position = Math.max(0, Math.min(photos.length - 1, initialIndex));
    this.scope.register([], 'Escape', () => { this.close(); return false; });
    this.scope.register([], 'ArrowLeft', () => { this.move(-1); return false; });
    this.scope.register([], 'ArrowRight', () => { this.move(1); return false; });
  }

  onOpen(): void {
    this.modalEl.addClass('dayline-lightbox');
    this.renderPhoto();
  }

  onClose(): void {
    this.revision++;
    this.touchStart = undefined;
    this.cancelDecode();
    this.contentEl.empty();
    this.release?.();
  }

  private cancelDecode(): void {
    if (!this.candidate) return;
    this.candidate.onload = this.candidate.onerror = null;
    this.candidate.removeAttribute('src');
    this.candidate = undefined;
  }

  private move(delta: number): void {
    const next = this.position + delta;
    if (this.saving || next < 0 || next >= this.photos.length) return;
    this.position = next;
    this.renderPhoto();
  }

  private renderPhoto(): void {
    const revision = ++this.revision;
    const photo = this.photos[this.position];
    const { settings, mediaService } = this.plugin;
    this.contentEl.empty();
    this.cancelDecode();
    if (!photo) return;
    // Preserve the first resolution even if a rename mutates TFile.path or
    // navigation returns to this photo after the link has been retargeted.
    const snapshot = this.snapshots.get(photo) ?? this.plugin.captureJournalPhoto(photo.entryPath, photo.attachment, photo.origin);
    this.snapshots.set(photo, snapshot);
    this.titleEl.setText(formatMemoryDate(photo.date, settings));
    this.titleEl.createSpan({ cls: 'dayline-lightbox-position', text: ' · ' + String(this.position + 1) + ' / ' + String(this.photos.length), attr: { 'aria-live': 'polite' } });
    const stage = this.contentEl.createDiv({ cls: 'dayline-lightbox-stage' });
    const image = stage.createEl('img', { attr: { alt: photo.title } });
    const status = stage.createDiv({ cls: 'dayline-lightbox-status', attr: { role: 'status' } });
    const navigation = stage.createDiv({ cls: 'dayline-lightbox-nav' });
    for (const [delta, key, icon] of [[-1, 'previousPhoto', 'chevron-left'], [1, 'nextPhoto', 'chevron-right']] as const) {
      const button = navigation.createEl('button', { attr: { type: 'button', 'aria-label': t(settings, key) } });
      setIcon(button, icon);
      button.disabled = !this.photos[this.position + delta];
      button.onclick = () => this.move(delta);
    }
    this.touchStart = undefined;
    stage.addEventListener('touchstart', (event) => {
      this.touchStart = event.touches.length === 1 ? event.touches[0] : undefined;
    }, { passive: true });
    stage.addEventListener('touchcancel', () => { this.touchStart = undefined; });
    stage.addEventListener('touchend', (event) => {
      const start = this.touchStart;
      this.touchStart = undefined;
      const end = event.changedTouches[0];
      if (!start || !end) return;
      const horizontal = end.clientX - start.clientX;
      if (Math.abs(horizontal) > Math.max(48, Math.abs(end.clientY - start.clientY))) this.move(horizontal > 0 ? -1 : 1);
    }, { passive: true });
    const footer = this.contentEl.createDiv({ cls: 'dayline-lightbox-footer' });
    const info = footer.createDiv({ cls: 'dayline-lightbox-info' });
    info.createEl('strong', { text: photo.title });
    const exif = info.createDiv({ cls: 'dayline-lightbox-exif' });
    const actions = footer.createDiv({ cls: 'dayline-modal-actions' });
    const action = (icon: string) => {
      const button = actions.createEl('button', { type: 'button' });
      setIcon(button.createSpan({ attr: { 'aria-hidden': 'true' } }), icon);
      return button;
    };
    const cover = action('image');
    const coverLabel = cover.createSpan();
    const favorite = action('star');
    const favoriteLabel = favorite.createSpan();
    const open = action('book-open');
    open.addClass('mod-cta');
    open.createSpan({ text: t(settings, 'openOriginalJournal') });
    const syncActions = () => {
      cover.disabled = photo.isCover;
      coverLabel.setText(t(settings, photo.isCover ? 'currentCover' : 'setJournalCover'));
      favorite.disabled = false;
      favorite.setAttribute('aria-pressed', String(photo.isFavorite));
      favorite.setAttribute('aria-label', t(settings, photo.isFavorite ? 'unfavorite' : 'favorite'));
      favoriteLabel.setText(t(settings, photo.isFavorite ? 'favorited' : 'favorite'));
    };
    syncActions();
    const mutate = async (write: () => Promise<void>) => {
      if (this.saving || revision !== this.revision) return;
      this.saving = cover.disabled = favorite.disabled = true;
      try { await write(); }
      catch { new Notice(t(settings, 'journalActionFailed')); }
      finally {
        this.saving = false;
        if (this.revision === revision) syncActions();
      }
    };
    cover.onclick = () => { void mutate(async () => {
      await this.plugin.setJournalCover(photo.entryPath, snapshot.attachment.link, photo.origin, snapshot);
      for (const item of this.photos) if (item.entryPath === photo.entryPath) item.isCover = item.id === photo.id;
    }); };
    favorite.onclick = () => { void mutate(async () => {
      const value = await this.plugin.toggleJournalFavorite(photo.entryPath, photo.origin, snapshot);
      for (const item of this.photos) if (item.entryPath === photo.entryPath) item.isFavorite = value;
    }); };
    open.onclick = () => { this.close(); void this.plugin.openJournalPath(photo.entryPath).catch(() => new Notice(t(settings, 'journalActionFailed'))); };
    image.onerror = () => {
      if (revision === this.revision) status.setText(t(settings, 'photoUnavailable'));
    };
    image.onload = () => { status.empty(); };
    const preview = mediaService.loadCover(photo.attachment).catch(() => null);
    void preview.then(async (coverResult) => {
      if (revision !== this.revision) return;
      if (coverResult?.url) image.src = coverResult.url;
      const full = await mediaService.loadFullImage(photo.attachment).catch(() => null);
      if (revision !== this.revision) return;
      if (full && full !== coverResult?.url) {
        const candidate = this.candidate = createEl('img');
        candidate.onload = () => { if (revision === this.revision) image.src = full; };
        candidate.onerror = () => { if (!coverResult?.url && revision === this.revision) status.setText(t(settings, 'photoUnavailable')); };
        candidate.src = full;
      } else if (!coverResult?.url) status.setText(t(settings, 'photoUnavailable'));
    });
    if (settings.showExif) void mediaService.getMetadata(photo.attachment).then((metadata) => {
      if (this.revision !== revision || !settings.showExif) return;
      const fields = formatMediaMetadataForDisplay(metadata) ?? [];
      for (const field of fields) {
        if (!settings.exifReverseGeocode && /gps|place/.test(field.key)) continue;
        if (field.key === 'exif_software' || field.key === 'exif_date') continue;
        const label = localize(getDisplayLanguage(settings), field.key);
        exif.createSpan({ text: field.key === 'exif_iso' ? 'ISO ' + field.value : field.value, attr: { title: label, 'aria-label': label + ' ' + field.value } });
      }
    }).catch(() => undefined);
  }
}

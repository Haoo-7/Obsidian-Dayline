import { formatCalendarMonth, getDisplayLanguage, LOCALE_TAGS, t, type LanguageSettings } from './i18n';
import { buildGalleryModel, shouldDefaultToFlatGallery, type GalleryMonthAlbum, type GalleryPhotoItem } from './journal-gallery';
import type { MediaService } from './media-service';
import type { JournalEntry, JournalFilter } from './types';

interface GalleryHost {
  settings: LanguageSettings;
  mediaService: Pick<MediaService, 'loadCover'>;
  openPhotoLightbox(photos: GalleryPhotoItem[], position: number): void;
}

interface Tile {
  button: HTMLButtonElement;
  image: HTMLImageElement;
  fingerprint: string;
  photo: GalleryPhotoItem;
  index: number;
  month?: string;
  loading?: boolean;
}

// Bound the number of nodes built on each search keystroke. The lightbox
// always navigates the entire result set, including still-unmounted rows.
const PAGE = 100;

export class JournalGalleryView {
  private tiles = new Map<string, Tile>();
  private observer?: IntersectionObserver;
  private model?: ReturnType<typeof buildGalleryModel>;
  private photos?: GalleryPhotoItem[];
  private filterKey?: string;
  private mode: 'months' | 'flat' = 'months';
  private selectedMonth?: string;
  private albumScroll = 0;
  private revision = 0;
  private limit = PAGE;

  constructor(private readonly root: HTMLElement, private readonly scroll: HTMLElement, private readonly host: GalleryHost) {
    root.addEventListener('click', this.click);
    root.addEventListener('error', this.imageError, true);
  }

  destroy(): void {
    this.root.removeEventListener('click', this.click);
    this.root.removeEventListener('error', this.imageError, true);
    this.hide();
  }

  hide(): void {
    this.observer?.disconnect();
    this.observer = undefined;
    this.model = this.photos = undefined;
    this.tiles.clear();
    this.root.empty();
  }

  update(entries: JournalEntry[], filter: JournalFilter, revision: number): void {
    const key = JSON.stringify(filter);
    if (this.filterKey !== key) {
      this.filterKey = key;
      this.mode = shouldDefaultToFlatGallery(filter) ? 'flat' : 'months';
      this.selectedMonth = undefined;
      this.limit = PAGE;
    }
    this.revision = revision;
    this.model = buildGalleryModel(entries);
    this.paint();
  }

  private readonly click = (event: MouseEvent): void => {
    const button = (event.target as Element)?.closest('button');
    if (!button || !this.root.contains(button)) return;
    const action = button.dataset.galleryAction;
    const tile = this.tiles.get(button.dataset.galleryKey ?? '');
    if (tile && this.photos) {
      this.host.openPhotoLightbox(this.photos, tile.index);
      return;
    }
    if (action === 'more') {
      const first = this.limit;
      this.limit += PAGE;
      this.paint();
      this.root.querySelectorAll<HTMLButtonElement>('.dayline-photo-tile')[first]?.focus();
      return;
    }
    const backTo = this.selectedMonth;
    if (tile?.month) {
      this.albumScroll = this.scroll.scrollTop;
      this.selectedMonth = tile.month;
    } else if (action) {
      this.selectedMonth = undefined;
      this.mode = action === 'flat' ? 'flat' : 'months';
    } else return;
    this.limit = PAGE;
    this.paint();
    this.scroll.scrollTop = action === 'back' ? this.albumScroll : 0;
    const focus = action === 'back' && backTo ? this.tiles.get(backTo)?.button
      : this.root.querySelector<HTMLButtonElement>('[aria-pressed="true"], [data-gallery-action="back"]');
    focus?.focus({ preventScroll: true });
  };

  private readonly imageError = (event: Event): void => {
    const button = (event.target as Element)?.closest('button');
    if (button) this.unavailable(button);
  };

  private unavailable(button: HTMLButtonElement): void {
    button.addClass('is-unavailable');
    button.title = t(this.host.settings, 'photoUnavailable');
  }

  private async load(tile: Tile): Promise<void> {
    if (tile.loading || tile.image.hasAttribute('src')) return;
    tile.loading = true;
    const result = await this.host.mediaService.loadCover(tile.photo.attachment).catch(() => null);
    tile.loading = false;
    if (this.tiles.get(tile.button.dataset.galleryKey ?? '') !== tile) return;
    if (result?.url) tile.image.src = result.url;
    else this.unavailable(tile.button);
  }

  private paint(): void {
    const { model, root, host: { settings } } = this;
    if (!model) return;
    const album = model.years.find(group => group.year === this.selectedMonth?.slice(0, 4))
      ?.months.find(item => item.monthKey === this.selectedMonth);
    this.selectedMonth = album?.monthKey;
    this.photos = this.mode === 'flat' ? model.flatPhotos : album?.photos;
    const previous = this.tiles;
    const focused = (root.ownerDocument.activeElement as HTMLElement | null)?.dataset.galleryKey;
    this.tiles = new Map();
    this.observer?.disconnect();
    this.observer = typeof IntersectionObserver === 'undefined' ? undefined : new IntersectionObserver((observations, observer) => {
      if (observer !== this.observer) return;
      for (const { target, isIntersecting } of observations) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        const tile = this.tiles.get((target as HTMLElement).dataset.galleryKey ?? '');
        if (tile) void this.load(tile);
      }
    }, { root: this.scroll, rootMargin: '240px' });
    root.empty();
    const locale = LOCALE_TAGS[getDisplayLanguage(settings)];
    const monthLabel = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
    const fullMonth = (month: GalleryMonthAlbum) => formatCalendarMonth(Number(month.year), Number(month.monthKey.slice(5)), settings);
    const count = (n: number) => t(settings, 'photoCount', { count: n });
    const toolbar = root.createDiv({ cls: 'dayline-gallery-toolbar' });
    if (album) {
      toolbar.createEl('button', { text: '← ' + t(settings, 'backToAlbums'), attr: { type: 'button', 'data-gallery-action': 'back' } });
      toolbar.createEl('strong', { text: fullMonth(album) + ' · ' + count(album.photoCount) });
    } else {
      const title = this.photos ? count(model.totalPhotos) : model.years[0]?.year;
      toolbar.createEl('h3', { cls: 'dayline-gallery-year', text: title ?? '' });
      const modes = toolbar.createDiv({ cls: 'dayline-gallery-switch' });
      for (const [mode, key] of [['months', 'monthAlbums'], ['flat', 'allPhotos']]) {
        modes.createEl('button', { text: t(settings, key), attr: { type: 'button', 'data-gallery-action': mode, 'aria-pressed': String(this.mode === mode) } });
      }
    }
    const add = (grid: HTMLElement, photo: GalleryPhotoItem, index: number, month?: GalleryMonthAlbum) => {
      const key = month?.monthKey ?? photo.id;
      const label = month ? fullMonth(month) + ', ' + count(month.photoCount) : [photo.title, photo.date].filter(Boolean).join(', ');
      const fingerprint = JSON.stringify([this.revision, label, photo.id, photo.attachment.link, photo.isFavorite, photo.isCover]);
      let tile = previous.get(key);
      if (tile?.fingerprint === fingerprint && !tile.button.classList.contains('is-unavailable')) {
        tile.index = index;
        tile.photo = photo;
        grid.append(tile.button);
      } else {
        const button = grid.createEl('button', { cls: month ? 'dayline-month-cover' : 'dayline-photo-tile',
          attr: { type: 'button', 'aria-label': label, 'data-gallery-key': key } });
        const image = button.createEl('img', { attr: { alt: '', decoding: 'async' } });
        if (month) {
          button.createSpan({ cls: 'dayline-month-label', text: monthLabel.format(new Date(key + '-01T00:00:00Z')) });
          button.createSpan({ cls: 'dayline-month-count', text: '+' + String(month.photoCount), attr: { 'aria-hidden': 'true' } });
        }
        tile = { fingerprint, button, image, photo, index, month: month?.monthKey };
      }
      this.tiles.set(key, tile);
      if (tile.image.hasAttribute('src') || tile.loading) return;
      if (this.observer) this.observer.observe(tile.button);
      else void this.load(tile);
    };
    if (!model.totalPhotos) root.createEl('p', { cls: 'journal-timeline-empty', text: t(settings, 'noGalleryPhotos') });
    else if (this.photos) {
      const grid = root.createDiv({ cls: 'dayline-gallery-photos' });
      this.photos.slice(0, this.limit).forEach((photo, index) => add(grid, photo, index));
      if (this.photos.length > this.limit) root.createEl('button', {
        cls: 'journal-timeline-load-more', text: t(settings, 'showMorePhotos', { count: Math.min(PAGE, this.photos.length - this.limit) }),
        attr: { type: 'button', 'data-gallery-action': 'more' },
      });
    } else {
      for (const group of model.years) {
        if (group !== model.years[0]) root.createEl('h3', { cls: 'dayline-gallery-year', text: group.year });
        const grid = root.createDiv({ cls: 'dayline-gallery-albums' });
        for (const month of group.months) add(grid, month.coverPhoto, 0, month);
      }
    }
    if (focused) this.tiles.get(focused)?.button.focus({ preventScroll: true });
  }
}

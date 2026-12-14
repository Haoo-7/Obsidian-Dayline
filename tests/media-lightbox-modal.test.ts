// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { MediaLightboxModal } from '../src/media-lightbox-modal';
import { RandomMemoryModal } from '../src/random-memory-modal';
import { RandomMemoryDeck } from '../src/random-memory';
import { collectJournalPhotos } from '../src/journal-gallery';
import { mediaAttachmentsFromLinks } from '../src/media-links';
import type { JournalEntry, MediaAttachment } from '../src/types';
import type { MediaService } from '../src/media-service';

vi.mock('obsidian', () => ({
  Modal: class {
    modalEl = createDiv();
    titleEl = this.modalEl.createDiv();
    contentEl = this.modalEl.createDiv();
    handlers = new Map<string, () => void>();
    scope = { register: (_keys: string[], name: string, callback: () => void) => this.handlers.set(name, callback) };
    setTitle(title: string) { this.titleEl.setText(title); }
    onClose() {}
    close() { this.onClose(); }
  },
  Notice: class {},
  setIcon: vi.fn(),
}));

function press(modal: unknown, key: string) {
  (modal as { handlers: Map<string, () => void> }).handlers.get(key)!();
}
function journal(date: string): JournalEntry {
  const path = date + '.md';
  return { date, path, title: 'Lake', excerpt: 'Lake Waterfront', searchText: '# Lake\nWaterfront', favorite: false,
    media: mediaAttachmentsFromLinks(['a.jpg', '[[b.jpg|200]]'], path), cover: 'a.jpg' } as JournalEntry;
}
function actions() {
  return {
    settings: { displayLanguage: 'en', showExif: true, exifReverseGeocode: false },
    mediaService: {
      loadCover: vi.fn(async () => ({ url: 'preview.jpg' })),
      loadFirstCover: vi.fn(async () => ({ url: 'cover.jpg' })),
      loadFullImage: vi.fn(async () => 'full.jpg'),
      getMetadata: vi.fn(async () => ({ kind: 'image', iso: 125, latitude: 37, longitude: 108 })),
    } as unknown as MediaService,
    captureJournalPhoto: vi.fn((_path: string, attachment: MediaAttachment) => ({ attachment, target: null })),
    toggleJournalFavorite: vi.fn(async () => true),
    setJournalCover: vi.fn(async () => undefined),
    openJournalPath: vi.fn(async () => undefined),
  };
}
const entry = journal('2026-01-25');

describe('lightbox', () => {
  it('shows the preview before decoding, ignores stale navigation, honors GPS privacy and releases on Escape', async () => {
    const plugin = actions();
    const released = vi.fn();
    const modal = new MediaLightboxModal({} as App, plugin, collectJournalPhotos(entry), 0, released);
    modal.onOpen();
    const image = () => modal.contentEl.querySelector('img')!;
    const candidate = () => (modal as unknown as { candidate: HTMLImageElement }).candidate;
    await vi.waitFor(() => expect(candidate()).toBeTruthy());
    expect(image().getAttribute('src')).toBe('preview.jpg');
    expect(modal.contentEl.textContent).toContain('ISO 125');
    expect(modal.contentEl.textContent).not.toContain('37.0000');
    const first = candidate();
    press(modal, 'ArrowRight');
    expect(first.onload).toBeNull();
    expect(modal.titleEl.textContent).toContain('2 / 2');
    await vi.waitFor(() => expect(candidate()).toBeTruthy());
    candidate().dispatchEvent(new Event('load'));
    expect(image().getAttribute('src')).toBe('full.jpg');
    press(modal, 'ArrowLeft');
    expect(modal.titleEl.textContent).toContain('1 / 2');
    press(modal, 'Escape');
    expect(released).toHaveBeenCalledOnce();
    expect(modal.contentEl.childElementCount).toBe(0);
  });

  it('does not load EXIF when disabled, handles swipes, and updates both actions without reloading the image', async () => {
    const plugin = actions();
    plugin.settings.showExif = false;
    const modal = new MediaLightboxModal({} as App, plugin, collectJournalPhotos(entry));
    modal.onOpen();
    const stage = modal.contentEl.querySelector<HTMLElement>('.dayline-lightbox-stage')!;
    const touch = (type: string, x: number) => {
      const point = { clientX: x, clientY: 50 };
      stage.dispatchEvent(Object.assign(new Event(type), { touches: [point], changedTouches: [point] }));
    };
    touch('touchstart', 120);
    touch('touchend', 20);
    const [cover, favorite, open] = Array.from(modal.contentEl.querySelectorAll<HTMLButtonElement>('.dayline-modal-actions button'));
    expect(cover.disabled).toBe(false);
    cover.click();
    await vi.waitFor(() => expect(favorite.disabled).toBe(false));
    const snapshot = plugin.captureJournalPhoto.mock.results[1].value;
    expect(snapshot.attachment.link).toBe('[[b.jpg|200]]');
    expect(plugin.setJournalCover).toHaveBeenCalledWith(entry.path, '[[b.jpg|200]]', entry, snapshot);
    expect(cover.disabled).toBe(true);
    favorite.click();
    await vi.waitFor(() => expect(favorite.getAttribute('aria-pressed')).toBe('true'));
    expect(plugin.toggleJournalFavorite).toHaveBeenCalledWith(entry.path, entry, snapshot);
    expect(plugin.mediaService.getMetadata).not.toHaveBeenCalled();
    expect(plugin.mediaService.loadCover).toHaveBeenCalledTimes(2);
    open.click();
    expect(plugin.openJournalPath).toHaveBeenCalledWith(entry.path);
  });

  it('ignores preview and metadata completions after close and keeps a usable fallback when full resolution fails', async () => {
    const plugin = actions();
    vi.mocked(plugin.mediaService.loadFullImage).mockRejectedValue(new Error('unavailable'));
    const modal = new MediaLightboxModal({} as App, plugin, collectJournalPhotos(entry));
    modal.onOpen();
    await vi.waitFor(() => expect(plugin.mediaService.loadFullImage).toHaveBeenCalledOnce());
    expect(modal.contentEl.querySelector('img')?.getAttribute('src')).toBe('preview.jpg');
    press(modal, 'ArrowRight');
    modal.close();
    await Promise.resolve();
    expect(plugin.mediaService.loadFullImage).toHaveBeenCalledOnce();
    expect(modal.contentEl.textContent).toBe('');
  });
});

describe('random memory modal', () => {
  it('splits the title from the body, shows relative time and advances with R or space', () => {
    const plugin = actions();
    const release = vi.fn();
    const deck = new RandomMemoryDeck([entry, journal('2026-02-01')], () => 0);
    const modal = new RandomMemoryModal({} as App, plugin, deck, '2026-02-03', release);
    modal.onOpen();
    expect(modal.contentEl.querySelector('p')?.textContent).toBe('Waterfront');
    expect(modal.contentEl.querySelector('h3')?.textContent).toBe('Lake');
    expect(modal.contentEl.textContent).toContain('9 days ago');
    expect(plugin.mediaService.loadFirstCover).toHaveBeenCalledWith(entry.media, entry.media![0]);
    press(modal, 'r');
    expect(modal.contentEl.querySelector('time')?.dateTime).toBe('2026-02-01');
    press(modal, ' ');
    modal.contentEl.querySelector<HTMLButtonElement>('.mod-cta')!.click();
    expect(plugin.openJournalPath).toHaveBeenCalledWith(entry.path);
    expect(release).toHaveBeenCalledOnce();
  });

  it('ignores a late cover after clicking next and keeps keyboard focus on the new action', async () => {
    const plugin = actions();
    const other: JournalEntry = { ...journal('2026-02-01'), mood: {
      score: 1, labels: [], recordedAt: '2026-02-01T12:00:00Z', updatedAt: '2026-02-01T12:00:00Z',
    } };
    const covers = vi.mocked(plugin.mediaService.loadFirstCover);
    let finish!: (cover: { url: string; attachment: MediaAttachment }) => void;
    covers.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const modal = new RandomMemoryModal({} as App, plugin, new RandomMemoryDeck([entry, other], () => 0), '2026-02-03', vi.fn());
    document.body.append(modal.modalEl);
    try {
      modal.onOpen();
      const oldImage = modal.contentEl.querySelector('img')!;
      modal.contentEl.querySelector<HTMLButtonElement>('button')!.click();
      const current = modal.contentEl.querySelector('img')!;
      await vi.waitFor(() => expect(current.getAttribute('src')).toBe('cover.jpg'));
      expect(modal.contentEl.querySelector('time')?.dateTime).toBe(other.date);
      expect(modal.contentEl.querySelector('.dayline-memory-mood')).not.toBeNull();
      expect(document.activeElement).toBe(modal.contentEl.querySelector('button'));
      finish({ url: 'old.jpg', attachment: entry.media![0] });
      await Promise.resolve();
      expect(oldImage.hasAttribute('src')).toBe(false);
      expect(current.getAttribute('src')).toBe('cover.jpg');
    } finally {
      modal.close();
      modal.modalEl.remove();
    }
  });

  it('releases the modal and ignores a cover that arrives after closing', async () => {
    const plugin = actions();
    const release = vi.fn();
    const modal = new RandomMemoryModal({} as App, plugin, new RandomMemoryDeck([entry]), '2026-02-03', release);
    modal.onOpen();
    const image = modal.contentEl.querySelector('img')!;
    modal.close();
    await Promise.resolve();
    expect(release).toHaveBeenCalledOnce();
    expect(image.hasAttribute('src')).toBe(false);
    expect(modal.contentEl.childElementCount).toBe(0);
  });

  it('keeps the text and original note available after a failed cover, and skips image loads for text notes', async () => {
    const plugin = actions();
    vi.mocked(plugin.mediaService.loadFirstCover).mockRejectedValueOnce(new Error('missing'));
    const other = { ...journal('2026-02-01'), media: [], cover: undefined };
    const modal = new RandomMemoryModal({} as App, plugin, new RandomMemoryDeck([entry, other], () => 0), '2026-02-03', vi.fn());
    modal.onOpen();
    await vi.waitFor(() => expect(modal.contentEl.querySelector('img')).toBeNull());
    expect(modal.contentEl.querySelector('p')?.textContent).toBe('Waterfront');
    press(modal, ' ');
    expect(modal.contentEl.querySelector('img')).toBeNull();
    expect(plugin.mediaService.loadFirstCover).toHaveBeenCalledOnce();
    modal.contentEl.querySelector<HTMLButtonElement>('.mod-cta')!.click();
    expect(plugin.openJournalPath).toHaveBeenCalledWith(other.path);
  });

  it('offers a localized empty state without unusable controls', () => {
    const modal = new RandomMemoryModal({} as App, actions(), new RandomMemoryDeck([]), '2026-02-03', vi.fn());
    modal.onOpen();
    expect(modal.contentEl.textContent).toContain('No past journal');
    expect(modal.contentEl.querySelector('button')).toBeNull();
  });
});

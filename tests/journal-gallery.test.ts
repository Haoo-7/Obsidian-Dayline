import { describe, expect, it } from 'vitest';
import { buildGalleryModel, collectJournalPhotos, pickMonthCover, shouldDefaultToFlatGallery } from '../src/journal-gallery';
import { createMediaAttachment } from '../src/media-links';
import type { JournalEntry, JournalFilter } from '../src/types';

function note(date: string, favorite = false, cover?: string): JournalEntry {
  const path = date + '.md';
  return { path, date, favorite, cover, title: date, media: [createMediaAttachment(date + '.jpg', path)!] } as JournalEntry;
}

describe('photo gallery', () => {
  it('keeps the original link, deduplicates per note, and includes an explicit cover even if it is not embedded', () => {
    const entry = note('2026-05-05', true, '[[portrait.heic]]');
    entry.media = ['![[hill top.jpg|120]]', 'hill%20top.jpg', 'clip.mov', 'a.pdf', 'b.wav'].map(link => createMediaAttachment(link, entry.path)!);
    const photos = collectJournalPhotos(entry);
    expect(photos.map(p => [p.attachment.link, p.isCover])).toEqual([['![[hill top.jpg|120]]', false], ['[[portrait.heic]]', true]]);
    expect(collectJournalPhotos({ ...entry, cover: '[[hill top.jpg]]' })).toMatchObject([{ isCover: true }]);
    expect(collectJournalPhotos({ ...entry, media: undefined, attachments: ['sky.avif'], cover: 'music.ogg' })).toMatchObject([{ attachment: { link: 'sky.avif' } }]);
  });

  it('groups newest first and keeps the same photo in different journal contexts', () => {
    const model = buildGalleryModel([note('2025-03-05'), note('2026-01-02'), note('2026-04-05', true, 'cover.png'), note('2026-04-17', false, 'cover.png')]);
    expect(model.years.map(y => y.months.map(m => m.monthKey))).toEqual([['2026-04', '2026-01'], ['2025-03']]);
    expect(model.totalPhotos).toBe(6);
    expect(new Set(model.flatPhotos.map(photo => photo.id)).size).toBe(6);
    expect(model.years[0].months[0]).toMatchObject({ favoriteCount: 2, photoCount: 4, coverPhoto: { date: '2026-04-05', isCover: true } });
  });

  it('prefers favorite covers, then favorites, explicit covers, and the newest image within each tier', () => {
    const photos = [
      note('2026-02-01', true, 'a.jpg'), note('2026-02-02', true, 'b.jpg'), note('2026-02-03', true),
      note('2026-02-04', false, 'c.jpg'), note('2026-02-05'),
    ].flatMap(collectJournalPhotos);
    expect(pickMonthCover(photos)?.attachment.link).toBe('b.jpg');
    expect(pickMonthCover(photos.filter(p => !p.isFavorite || !p.isCover))?.date).toBe('2026-02-03');
    expect(pickMonthCover(photos.filter(p => !p.isFavorite))?.attachment.link).toBe('c.jpg');
    expect(pickMonthCover(photos.filter(p => !p.isFavorite && !p.isCover))?.date).toBe('2026-02-05');
    expect(pickMonthCover([])).toBeUndefined();
  });

  it('uses flat results for each active filter including a neutral mood', () => {
    const active: JournalFilter[] = [{ query: 'lake' }, { from: '2026-07-12' }, { to: '2026-07-13' },
      { sourceId: 'daily' }, { moodScore: 0 }, { favoriteOnly: true }, { media: 'none' }, { location: 'home' }, { tag: '#lake' }];
    expect(active.every(shouldDefaultToFlatGallery)).toBe(true);
    expect(shouldDefaultToFlatGallery({ query: '  ', media: 'all', favoriteOnly: false })).toBe(false);
  });
});

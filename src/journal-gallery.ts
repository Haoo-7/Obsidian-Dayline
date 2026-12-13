import { displayableJournalMedia } from './journal-timeline-filters';
import { createMediaAttachment } from './media-links';
import type { JournalEntry, JournalFilter, MediaAttachment } from './types';

export interface GalleryPhotoItem {
  id: string;
  entryPath: string;
  origin: JournalEntry;
  date: string;
  title: string;
  attachment: MediaAttachment;
  isCover: boolean;
  isFavorite: boolean;
  moodScore?: number;
  year: string;
  monthKey: string;
}

export interface GalleryMonthAlbum {
  year: string;
  monthKey: string;
  photoCount: number;
  favoriteCount: number;
  coverPhoto: GalleryPhotoItem;
  photos: GalleryPhotoItem[];
}

export function collectJournalPhotos(entry: JournalEntry): GalleryPhotoItem[] {
  const cover = entry.cover && createMediaAttachment(entry.cover, entry.path)?.normalizedLink;
  const seen = new Set<string>();
  return displayableJournalMedia(entry).flatMap((attachment) => {
    if (attachment.kind !== 'image' || seen.has(attachment.normalizedLink)) return [];
    seen.add(attachment.normalizedLink);
    return [{
      id: JSON.stringify([entry.path, attachment.normalizedLink]), entryPath: entry.path, origin: entry,
      date: entry.date, title: entry.title, attachment, isCover: cover === attachment.normalizedLink,
      isFavorite: Boolean(entry.favorite), moodScore: entry.mood?.score,
      year: entry.date.slice(0, 4), monthKey: entry.date.slice(0, 7),
    }];
  });
}

function priority(photo: GalleryPhotoItem): number {
  return Number(photo.isFavorite) * 2 + Number(photo.isCover);
}

export function pickMonthCover(photos: readonly GalleryPhotoItem[]): GalleryPhotoItem | undefined {
  let best: GalleryPhotoItem | undefined;
  for (const photo of photos) {
    if (!best || priority(photo) > priority(best) || (priority(photo) === priority(best) && photo.date > best.date)) best = photo;
  }
  return best;
}

export function buildGalleryModel(entries: readonly JournalEntry[]) {
  const flatPhotos = [...entries].sort((left, right) => right.date.localeCompare(left.date)).flatMap(collectJournalPhotos);
  const byMonth = new Map<string, GalleryPhotoItem[]>();
  for (const photo of flatPhotos) {
    const photos = byMonth.get(photo.monthKey);
    if (photos) photos.push(photo);
    else byMonth.set(photo.monthKey, [photo]);
  }
  const byYear = new Map<string, GalleryMonthAlbum[]>();
  for (const [monthKey, photos] of byMonth) {
    const coverPhoto = pickMonthCover(photos);
    if (!coverPhoto) continue;
    const { year } = coverPhoto;
    const album = { year, monthKey, photos, coverPhoto, photoCount: photos.length, favoriteCount: photos.filter((photo) => photo.isFavorite).length };
    const months = byYear.get(year);
    if (months) months.push(album);
    else byYear.set(year, [album]);
  }
  return { totalPhotos: flatPhotos.length, flatPhotos, years: Array.from(byYear, ([year, months]) => ({ year, months })) };
}

export function shouldDefaultToFlatGallery(filter: JournalFilter): boolean {
  return Boolean(filter.query?.trim() || filter.from || filter.to || filter.sourceId || filter.moodScore !== undefined
    || filter.favoriteOnly || (filter.media && filter.media !== 'all') || filter.location || filter.tag);
}

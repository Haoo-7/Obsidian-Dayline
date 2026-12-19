import { createMediaAttachment, isDisplayableMedia, mediaAttachmentsFromLinks } from './media-links';
import { normalizeJournalTag, normalizeJournalText, buildJournalSearchText } from './journal-search';
import type { JournalEntry, JournalFilter, JournalMediaFilter, MediaAttachment, MediaKind } from './types';

export const MISSING_LOCATION_FILTER = '__missing__';

export interface JournalLocationOption {
  value: string;
  label: string;
}

export interface JournalTagOption {
  value: string;
  label: string;
}

function coordinatePart(value: number | undefined, label: string): string {
  if (value === undefined || !Number.isFinite(value)) return '';
  return `${label} ${String(Number(value.toFixed(5)))}`;
}

/** A stable key for filtering a location with a name, coordinates, or neither. */
export function locationFilterKey(location: JournalEntry['location']): string {
  const name = normalizeJournalText(location?.name);
  if (name) return `name:${name}`;
  const latitude = location?.latitude;
  const longitude = location?.longitude;
  if (latitude !== undefined || longitude !== undefined) {
    return `coordinates:${latitude === undefined ? '' : Number(latitude.toFixed(5))},${longitude === undefined ? '' : Number(longitude.toFixed(5))}`;
  }
  return MISSING_LOCATION_FILTER;
}

export function locationFilterLabel(location: JournalEntry['location']): string {
  const name = typeof location?.name === 'string' ? location.name.trim() : '';
  if (name) return name;
  const coordinates = [
    coordinatePart(location?.latitude, 'lat'),
    coordinatePart(location?.longitude, 'lng'),
  ].filter(Boolean);
  return coordinates.join(', ') || MISSING_LOCATION_FILTER;
}

/**
 * Per-entry values that the filters derive over and over: the location key, the
 * normalized tag set, the displayable media list, and the fallback search text.
 * A timeline re-filters the whole index on every keystroke and rebuilds its
 * option lists on every index event, so without this each pass re-ran NFKC
 * normalization and media classification per entry.
 *
 * Entries are replaced rather than mutated (the index builds a fresh object per
 * read), so identity is a safe cache key and the WeakMap cannot outlive them.
 */
interface EntryDerived {
  locationKey?: string;
  normalizedTags?: Set<string>;
  media?: { displayable: MediaAttachment[]; displayableKinds: Set<MediaKind> };
  searchText?: string;
}

const ENTRY_DERIVED = new WeakMap<JournalEntry, EntryDerived>();

function derivedFor(entry: JournalEntry): EntryDerived {
  let derived = ENTRY_DERIVED.get(entry);
  if (!derived) {
    derived = {};
    ENTRY_DERIVED.set(entry, derived);
  }
  return derived;
}

function locationFor(entry: JournalEntry): string {
  return derivedFor(entry).locationKey ??= locationFilterKey(entry.location);
}

function tagsFor(entry: JournalEntry): Set<string> {
  const derived = derivedFor(entry);
  if (derived.normalizedTags) return derived.normalizedTags;
  // Set iteration preserves the first occurrence, just like the option map.
  const tags = new Set<string>();
  for (const tag of entry.tags || []) tags.add(normalizeJournalTag(tag));
  derived.normalizedTags = tags;
  return tags;
}

export function journalAttachments(entry: JournalEntry): MediaAttachment[] {
  return entry.media?.length ? entry.media : mediaAttachmentsFromLinks(entry.attachments ?? [], entry.path);
}

function mediaFor(entry: JournalEntry) {
  const derived = derivedFor(entry);
  if (derived.media) return derived.media;

  const displayable = journalAttachments(entry).filter(isDisplayableMedia);
  if (entry.cover) {
    const cover = createMediaAttachment(entry.cover, entry.path);
    if (cover && isDisplayableMedia(cover) && !displayable.some((item) => item.normalizedLink === cover.normalizedLink)) {
      displayable.push(cover);
    }
  }
  const displayableKinds = new Set<MediaKind>();
  for (const item of displayable) displayableKinds.add(item.kind);

  derived.media = { displayable, displayableKinds };
  return derived.media;
}

/** Build first-seen, deduplicated location options from the current entry order. */
export function buildJournalLocationOptions(entries: JournalEntry[]): JournalLocationOption[] {
  const options = new Map<string, JournalLocationOption>();
  for (const entry of entries) {
    const value = locationFor(entry);
    if (options.has(value)) continue;
    options.set(value, {
      value,
      label: value === MISSING_LOCATION_FILTER ? 'No location' : locationFilterLabel(entry.location),
    });
  }
  return Array.from(options.values());
}

export function buildJournalTagOptions(entries: JournalEntry[]): JournalTagOption[] {
  const options = new Map<string, JournalTagOption>();
  for (const entry of entries) {
    // `entry.tags` keeps its raw spelling and first-seen order; the option value
    // and label both come from the normalized form, which the derived record
    // already holds so this walk does not re-normalize every tag.
    for (const value of tagsFor(entry)) {
      if (!value || options.has(value)) continue;
      options.set(value, { value, label: `#${value}` });
    }
  }
  return Array.from(options.values());
}

/** Return displayable media, including a displayable frontmatter-only cover. */
export function displayableJournalMedia(entry: JournalEntry): NonNullable<JournalEntry['media']> {
  // Callers treat the result as their own list, so hand back a copy of the
  // cached one rather than the shared array.
  return mediaFor(entry).displayable.slice();
}

export function journalEntryMatchesMediaFilter(entry: JournalEntry, filter: JournalMediaFilter = 'all'): boolean {
  if (filter === 'all') return true;
  const derived = mediaFor(entry);
  if (filter === 'any') return derived.displayable.length > 0;
  if (filter === 'none') return derived.displayable.length === 0;
  return derived.displayableKinds.has(filter);
}

/**
 * The index stores NFKC-normalized, lowercased, whitespace-collapsed text in
 * `normalizedSearchText`, so it must be reused as-is instead of being normalized
 * again on every keystroke. Only entries without that index fall back to the raw
 * body/frontmatter text, which still needs normalization here.
 */
function fallbackSearchText(entry: JournalEntry): string {
  const indexed = entry.normalizedSearchText;
  if (indexed) return indexed;
  const derived = derivedFor(entry);
  if (derived.searchText !== undefined) return derived.searchText;
  derived.searchText = normalizeJournalText(entry.searchText || buildJournalSearchText({
    path: entry.path,
    title: entry.title,
    excerpt: entry.excerpt,
    sourceId: entry.sourceId,
    sourcePath: entry.sourcePath,
    sourceType: entry.sourceType,
    sourceLabel: entry.sourceLabel,
    location: entry.location,
    tags: entry.tags,
    activity: entry.activity,
    weather: entry.weather,
    uuid: entry.uuid,
    frontmatter: entry.frontmatter,
  }));
  return derived.searchText;
}

/**
 * A filter with everything that does not depend on the entry resolved once.
 * Normalizing the query, splitting it into terms, and normalizing the tag filter
 * used to happen inside the per-entry predicate, so a 5,000-entry vault ran
 * 5,000 identical NFKC passes per keystroke.
 */
export interface CompiledJournalFilter {
  from?: string;
  to?: string;
  sourceId?: string;
  moodScore?: number;
  moodLabel?: string;
  favoriteOnly: boolean;
  media?: JournalMediaFilter;
  location?: string;
  tag?: string;
  terms: string[];
}

export function compileJournalFilter(filter: JournalFilter = {}): CompiledJournalFilter {
  // Normalizing collapses runs of whitespace, so one space is a safe separator.
  const terms = normalizeJournalText(filter.query).split(' ').filter(Boolean);
  // AND semantics make the order irrelevant to the result, but not to the cost:
  // the longest term is the least likely to occur and the fastest to rule out,
  // so testing it first lets a non-matching entry fail after one scan.
  terms.sort((a, b) => b.length - a.length);
  const compiled: CompiledJournalFilter = {
    favoriteOnly: Boolean(filter.favoriteOnly),
    terms,
  };
  if (filter.from) compiled.from = filter.from;
  if (filter.to) compiled.to = filter.to;
  if (filter.sourceId) compiled.sourceId = filter.sourceId;
  if (filter.moodScore !== undefined) compiled.moodScore = filter.moodScore;
  if (filter.moodLabel) compiled.moodLabel = filter.moodLabel;
  if (filter.media) compiled.media = filter.media;
  if (filter.location) compiled.location = filter.location;
  if (filter.tag) compiled.tag = normalizeJournalTag(filter.tag);
  return compiled;
}

/** Match all active timeline filters with AND semantics. */
export function journalEntryMatchesCompiledFilter(entry: JournalEntry, filter: CompiledJournalFilter): boolean {
  if (filter.from && entry.date < filter.from) return false;
  if (filter.to && entry.date > filter.to) return false;
  if (filter.sourceId && entry.sourceId !== filter.sourceId) return false;
  if (filter.moodScore !== undefined && entry.mood?.score !== filter.moodScore) return false;
  if (filter.moodLabel && !entry.mood?.labels?.includes(filter.moodLabel)) return false;
  if (filter.favoriteOnly && !entry.favorite) return false;
  // Reject on the cheaper option keys before inspecting cover and media.
  if (filter.location && locationFor(entry) !== filter.location) return false;
  if (filter.tag !== undefined && !tagsFor(entry).has(filter.tag)) return false;
  if (filter.media && !journalEntryMatchesMediaFilter(entry, filter.media)) return false;
  if (filter.terms.length > 0) {
    const text = fallbackSearchText(entry);
    for (let i = 0; i < filter.terms.length; i++) {
      if (!text.includes(filter.terms[i])) return false;
    }
  }
  return true;
}

/** Match all active timeline filters with AND semantics. */
export function journalEntryMatchesFilter(entry: JournalEntry, filter: JournalFilter = {}): boolean {
  return journalEntryMatchesCompiledFilter(entry, compileJournalFilter(filter));
}

export function filterJournalEntries(entries: JournalEntry[], filter: JournalFilter = {}): JournalEntry[] {
  const compiled = compileJournalFilter(filter);
  return entries.filter((entry) => journalEntryMatchesCompiledFilter(entry, compiled));
}

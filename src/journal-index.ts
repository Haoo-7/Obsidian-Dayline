import {
  isPathInFolder,
  normalizeVaultPath,
  parseDateFromFilename,
  parseDateString,
} from './date-utils';
import { extractExcerpt } from './excerpt';
import type {
  JournalDiagnostic,
  JournalEntry,
  JournalFilter,
  JournalSource,
  MoodRecord,
} from './types';
import {
  dedupeMediaLinks,
  normalizeMediaLink,
  mediaAttachmentsFromLinks,
  mediaLinksFromValue,
} from './media-links';
import { buildJournalSearchText, parseJournalTags } from './journal-search';
import { filterJournalEntries } from './journal-timeline-filters';
import { parseMoodScore } from './mood';
import { parseDailyNotePath, resolveDailyNoteConfig } from './daily-note';
import type { DailyNoteConfig, DailyNoteSettings } from './daily-note';

export const DEFAULT_JOURNAL_SOURCES: JournalSource[] = [
  { id: 'daily', path: 'Calendar/Daily', type: 'daily', label: 'Daily notes' },
];

const JOURNAL_READ_CONCURRENCY = 4;

export interface JournalIndexSettings extends DailyNoteSettings {
  journalSources?: JournalSource[];
}

type IndexedSource = JournalSource & { dailyNoteConfig?: DailyNoteConfig };

export interface JournalIndexChange {
  type: 'full' | 'file';
  previous?: JournalEntry;
  entry?: JournalEntry;
}

type Listener = (entries: JournalEntry[], change: JournalIndexChange) => void;

/**
 * Work a rebuild finished before a file mutation interrupted it.
 *
 * `sourcesKey` pins the source model the entries were read under. The settings
 * object is the same across a retry, but the effective sources are not: the
 * core Daily Notes plugin can change folder or format while a rebuild is in
 * flight. Carrying entries across that change would leave notes from the old
 * sources in an index that now claims the new ones.
 */
interface RebuildCarry {
  next: Map<string, JournalEntry>;
  diagnostics: Map<string, JournalDiagnostic>;
  sourcesKey: string;
}

/** Identity of an effective source list, including each source's date field. */
function sourcesSignature(sources: IndexedSource[]): string {
  return JSON.stringify(sources.map((source) => ({
    id: source.id,
    path: source.path,
    type: source.type,
    dateField: source.dateField ?? null,
    label: source.label ?? null,
    dailyNoteConfig: source.dailyNoteConfig ?? null,
  })));
}

/**
 * Desktop startup must not build the initial index until Obsidian has both
 * restored the workspace and populated metadata embeds for the vault.
 */
export function waitForJournalIndexStartup(app: any): Promise<void> {
  const metadataCache = app?.metadataCache;
  const workspace = app?.workspace;
  const metadataReady = metadataCache?.initialized === true || typeof metadataCache?.on !== 'function'
    ? Promise.resolve()
    : new Promise<void>((resolve) => {
      let completed = false;
      let eventRef: any;
      const finish = () => {
        if (completed) return;
        completed = true;
        if (eventRef) metadataCache.offref?.(eventRef);
        resolve();
      };
      eventRef = metadataCache.on('resolved', finish);
      if (metadataCache.initialized === true) finish();
    });
  const layoutReady = typeof workspace?.onLayoutReady === 'function'
    ? new Promise<void>((resolve) => workspace.onLayoutReady(resolve))
    : Promise.resolve();
  return Promise.all([metadataReady, layoutReady]).then(() => undefined);
}

/** Start the initial index work without making a workspace view await it. */
export function startJournalIndexLoad(
  load: () => Promise<void>,
  onReady: () => void,
  onError: (error: unknown) => void,
): void {
  void Promise.resolve()
    .then(load)
    .then(onReady, onError);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

/**
 * Case-insensitive frontmatter lookup. The index reads ~25 fields per note and
 * each read used to allocate a key array and lowercase every key again, so a
 * 20-key frontmatter cost ~500 string allocations per note. `indexFrontmatter`
 * builds the lowercased key map once per note and the readers below reuse it.
 *
 * The map is deliberately scoped to one note rather than cached on the
 * frontmatter object: Obsidian and the tests both mutate a frontmatter record
 * in place, so an identity-keyed cache would keep serving the old fields.
 */
type FrontmatterKeys = Map<string, unknown>;

/**
 * A detached copy of a frontmatter record.
 *
 * `structuredClone` is correct but measured about 3 microseconds per note, which
 * is a fifth of the whole rebuild. Frontmatter is plain YAML data, so a
 * hand-rolled walk over its own keys is several times cheaper and covers the
 * shapes that actually occur; the generic clone stays as the fallback for
 * anything this walk cannot reproduce.
 */
function cloneFrontmatter(value: Record<string, unknown>): Record<string, unknown> {
  try {
    return clonePlainValue(value) as Record<string, unknown>;
  } catch {
    try {
      return structuredClone(value);
    } catch {
      return { ...value };
    }
  }
}

function clonePlainValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    const copy = new Array(value.length);
    for (let index = 0; index < value.length; index++) copy[index] = clonePlainValue(value[index]);
    return copy;
  }
  if (value instanceof Date) return new Date(value.getTime());
  if (value && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const copy: Record<string, unknown> = {};
    for (const key of Object.keys(source)) copy[key] = clonePlainValue(source[key]);
    return copy;
  }
  // A value this walk cannot reproduce (a class instance, a typed array) must
  // not be silently flattened; let the caller fall back.
  if (typeof value === 'function' || typeof value === 'symbol') throw new TypeError('uncloneable frontmatter value');
  return value;
}

function indexFrontmatter(frontmatter: Record<string, unknown>): FrontmatterKeys {
  const keys: FrontmatterKeys = new Map();
  for (const key of Object.keys(frontmatter)) {
    const lowered = key.toLowerCase();
    // `Object.keys().find()` returned the first match, so an earlier key wins.
    if (!keys.has(lowered)) keys.set(lowered, frontmatter[key]);
  }
  return keys;
}

function readField(
  frontmatter: Record<string, unknown>,
  field: string,
  keys?: FrontmatterKeys,
): unknown {
  const wanted = field.toLowerCase();
  if (keys) return keys.get(wanted);
  for (const key of Object.keys(frontmatter)) {
    if (key.toLowerCase() === wanted) return frontmatter[key];
  }
  return undefined;
}

function firstString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return undefined;
}

/** Unwrap an Obsidian wiki link before delegating to the shared date parser. */
function parseDateValue(value: unknown): string | null {
  if (typeof value === 'string') {
    const wiki = /^\[\[([^\]]+)\]\]$/.exec(value.trim());
    if (wiki) return parseDateString(wiki[1].split('|')[0].trim());
  }
  return parseDateString(value);
}

function parseConfiguredDate(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const date = parseConfiguredDate(item);
      if (date) return date;
    }
    return null;
  }
  return parseDateValue(value);
}

export function resolveJournalDate(
  fileName: string,
  frontmatter: Record<string, unknown>,
  configuredDateField?: string,
  dailyNoteDate?: string | null,
  keys?: FrontmatterKeys,
): { date: string | null; reason?: JournalDiagnostic['reason'] } {
  if (configuredDateField) {
    const configuredValue = readField(frontmatter, configuredDateField, keys);
    if (configuredValue !== undefined) {
      const configuredDate = parseConfiguredDate(configuredValue);
      return configuredDate
        ? { date: configuredDate }
        : { date: null, reason: 'invalid-date' };
    }
  }

  // Generic date fields are hints, not requirements: an empty YAML value
  // (`date:`), an unexpanded template, or an unrecognized format must not hide
  // the entry when the file name still carries a date. The first field that
  // parses wins, and one failure is remembered so a single diagnostic is still
  // recorded when nothing resolves.
  let invalidField = false;
  for (const field of ['date', 'creationDate']) {
    const value = readField(frontmatter, field, keys);
    if (value === undefined) continue;
    const date = parseConfiguredDate(value);
    if (date) return { date };
    invalidField = true;
  }

  const filenameDate = dailyNoteDate || parseDateFromFilename(fileName);
  if (filenameDate) return { date: filenameDate };
  if (invalidField) return { date: null, reason: 'invalid-date' };
  return {
    date: null,
    reason: /^(\d{4})-(\d{2})-(\d{2})(?=$|[ _-])/i.test(fileName.replace(/\.md$/i, ''))
      ? 'invalid-date'
      : 'missing-date',
  };
}

const TRUTHY_STRINGS = new Set(['true', '1', 'yes', 'y']);

export function asBoolean(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (typeof value === 'string') return TRUTHY_STRINGS.has(value.toLowerCase());
  return false;
}

export function isJournalFavorite(frontmatter: Record<string, unknown>): boolean {
  return Object.keys(frontmatter).some(key => {
    const lower = key.toLowerCase();
    return (lower === 'favorite' || lower === 'starred' || lower === 'pinned') && asBoolean(frontmatter[key]);
  });
}

export function hasJournalPhoto(frontmatter: Record<string, unknown>, target: string): boolean {
  return ['media', 'photos'].some(field => mediaLinksFromValue(readField(frontmatter, field))
    .some(link => normalizeMediaLink(link) === target));
}

function parseNumber(value: unknown): number | undefined {
  const result = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(result) ? result : undefined;
}

function parseCoordinate(value: unknown, minimum: number, maximum: number): number | undefined {
  const result = parseNumber(value);
  return result !== undefined && result >= minimum && result <= maximum ? result : undefined;
}

export function normalizeLocation(
  frontmatter: Record<string, unknown>,
  keys?: FrontmatterKeys,
): JournalEntry['location'] {
  const raw = readField(frontmatter, 'location', keys);
  const location = typeof raw === 'string'
    ? { name: raw.trim() }
    : Array.isArray(raw)
      ? { name: firstString(raw.find((item) => typeof item === 'string')),
          coordinates: raw.filter((item) => typeof item === 'number' || typeof item === 'string') }
      : asRecord(raw);
  const coordinates = readField(frontmatter, 'coordinates', keys) ?? location.coordinates;
  let latitude = parseCoordinate(readField(frontmatter, 'latitude', keys) ?? readField(frontmatter, 'lat', keys) ?? location.latitude ?? location.lat, -90, 90);
  let longitude = parseCoordinate(readField(frontmatter, 'longitude', keys) ?? readField(frontmatter, 'lng', keys) ?? location.longitude ?? location.lon ?? location.lng, -180, 180);

  if ((latitude === undefined || longitude === undefined) && (typeof coordinates === 'string' || Array.isArray(coordinates))) {
    const values = Array.isArray(coordinates) ? coordinates : coordinates.split(/[;,\s]+/);
    const parsedLatitude = parseCoordinate(values[0], -90, 90);
    const parsedLongitude = parseCoordinate(values[1], -180, 180);
    if (parsedLatitude !== undefined && parsedLongitude !== undefined) {
      latitude = parsedLatitude;
      longitude = parsedLongitude;
    }
  }

  const name = firstString(location.name ?? location.label ?? location.city ?? location.place ?? raw);
  if (!name && latitude === undefined && longitude === undefined) return undefined;
  return { name, latitude, longitude };
}

const TITLE_FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;
const TITLE_FENCED_BLOCK = /^\s*(```|~~~)[\s\S]*?^\s*\1\s*$/gm;

interface CachedHeading {
  heading?: unknown;
  level?: unknown;
}

function titleFromContent(
  fileName: string,
  content: string,
  frontmatter: Record<string, unknown>,
  headings?: CachedHeading[],
  keys?: FrontmatterKeys,
): { title: string; explicitTitle: boolean } {
  const explicit = firstString(readField(frontmatter, 'title', keys));
  // Only a frontmatter title is a statement of intent: it is what the timeline's
  // inline title editor writes. A heading or filename can be template filler.
  if (explicit) return { title: explicit, explicitTitle: true };
  // Obsidian's metadata cache only reports real headings, so a level-1 entry
  // here is authoritative and never comes from a fenced code block.
  if (Array.isArray(headings)) {
    const cached = firstString(headings.find((item) => Number(item?.level) === 1)?.heading);
    if (cached) return { title: cached, explicitTitle: false };
  }
  // Without a cache, strip frontmatter and fenced code blocks first so a
  // `# install deps` shell comment is not taken for the note title.
  const body = content
    .replace(TITLE_FRONTMATTER, '')
    .replace(TITLE_FENCED_BLOCK, ' ');
  const heading = /^#\s+(.+)$/m.exec(body)?.[1]?.trim();
  return { title: heading || fileName.replace(/\.md$/i, ''), explicitTitle: false };
}

function sourceForPath(path: string, sources: IndexedSource[]): IndexedSource | undefined {
  const normalizedPath = normalizeVaultPath(path);
  let match: IndexedSource | undefined;
  let matchLength = -1;
  for (const source of sources) {
    if (source.enabled === false) continue;
    if (source.dailyNoteConfig
      ? !parseDailyNotePath(source.dailyNoteConfig, normalizedPath)
      : !isPathInFolder(normalizedPath, source.path)) continue;
    // A nested source must win over an ancestor source listing it, so the
    // longest matching folder decides. Sources listed first win ties.
    const length = normalizeVaultPath(source.path).length;
    if (length > matchLength) {
      match = source;
      matchLength = length;
    }
  }
  return match;
}

function moodFromFrontmatter(
  frontmatter: Record<string, unknown>,
  keys?: FrontmatterKeys,
): MoodRecord | undefined {
  const score = parseMoodScore(readField(frontmatter, 'mood', keys));
  if (score === undefined) return undefined;
  const rawLabels = readField(frontmatter, 'mood_labels', keys);
  const labels = Array.isArray(rawLabels)
    ? rawLabels.map(String).map((value) => value.trim()).filter(Boolean)
    : typeof rawLabels === 'string'
      ? rawLabels.split(',').map((value) => value.trim()).filter(Boolean)
      : [];
  const rawNote = readField(frontmatter, 'mood_note', keys) ?? readField(frontmatter, 'mood_comment', keys);
  const now = new Date().toISOString();
  return {
    score,
    labels,
    ...(rawNote === null || rawNote === undefined || String(rawNote).trim() === '' ? {} : { note: String(rawNote) }),
    recordedAt: now,
    updatedAt: now,
  };
}

/** Newest first, then by path, matching the order every view renders in. */
function compareEntries(a: JournalEntry, b: JournalEntry): number {
  return b.date.localeCompare(a.date) || a.path.localeCompare(b.path);
}

/**
 * Index of the first element that sorts at or after `target`, assuming `entries`
 * is already sorted. Dates and paths are unique together, so at most one element
 * compares equal.
 */
function sortedLowerBound(entries: JournalEntry[], target: JournalEntry): number {
  let low = 0;
  let high = entries.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (compareEntries(entries[middle], target) < 0) low = middle + 1;
    else high = middle;
  }
  return low;
}

export class JournalIndex {
  private readonly app: any;
  private readonly getMood: (path: string) => MoodRecord | null | undefined;
  private readonly entryFiles = new WeakMap<JournalEntry, object>();
  private readonly entries = new Map<string, JournalEntry>();
  private readonly diagnostics = new Map<string, JournalDiagnostic>();
  private readonly listeners = new Set<Listener>();
  private refreshToken = 0;
  private mutationToken = 0;
  private nextFileRefreshToken = 0;
  private readonly fileRefreshTokens = new Map<string, number>();
  /**
   * Paths mutated since the in-flight rebuild started; they must be re-read.
   *
   * Only populated while a rebuild is running. Recording every vault event
   * unconditionally let a bulk delete of unrelated files leave thousands of
   * paths behind for the lifetime of the plugin.
   */
  private readonly mutatedPaths = new Set<string>();
  private rebuilding = false;
  /** Paths whose search text must be warmed before the next sweep. */
  private readonly coldPaths = new Set<string>();
  private sortedEntries: JournalEntry[] | null = null;
  /** Bumped on every published change; lets views memoize derived data. */
  private generation = 0;
  private entryPaths: { entries: JournalEntry[]; paths: Set<string> } | null = null;
  private warmHandle: number | null = null;
  private warmKind: 'idle' | 'timeout' | null = null;
  private warmCursor = 0;
  private refreshQueue: Promise<void> = Promise.resolve();
  private initializationPromise: Promise<void> | null = null;
  private initialized = false;
  private dailyNoteConfigKey = '';
  private configurationRefresh: Promise<void> | null = null;
  private currentSources: JournalSource[] = [];

  constructor(app: any, getMood: (path: string) => MoodRecord | null | undefined = () => undefined) {
    this.app = app;
    this.getMood = getMood;
  }

  get sources(): JournalSource[] {
    return this.currentSources.slice();
  }

  getDiagnostics(): JournalDiagnostic[] {
    return Array.from(this.diagnostics.values());
  }

  get isReady(): boolean {
    return this.initialized;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getEntries(): JournalEntry[] {
    if (!this.sortedEntries) {
      this.sortedEntries = Object.freeze(
        Array.from(this.entries.values()).sort(compareEntries),
      ) as JournalEntry[];
    }
    return this.sortedEntries;
  }

  /** A path may now point at a different TFile, even after a full rebuild. */
  matchesJournal(origin: JournalEntry, file: { path: string; name: string }, settings: JournalIndexSettings,
    frontmatter?: Record<string, unknown>): boolean {
    const current = this.getEntry(file.path);
    if (!origin || !current || origin.path !== file.path || origin.date !== current.date
      || this.entryFiles.get(origin) !== file || this.entryFiles.get(current) !== file) return false;
    const source = sourceForPath(file.path, this.resolveSources(settings));
    if (!source || source.id !== origin.sourceId || source.id !== current.sourceId) return false;
    if (!frontmatter) return true;
    return resolveJournalDate(file.name, frontmatter, source.dateField,
      source.dailyNoteConfig && parseDailyNotePath(source.dailyNoteConfig, file.path)).date === current.date;
  }

  /** A single entry by vault path, without scanning the sorted list. */
  getEntry(path: string): JournalEntry | undefined {
    return this.entries.get(normalizeVaultPath(path));
  }

  /**
   * Increments whenever the published entry list changes. Views derive option
   * lists and statistics from the whole index, so they key those results on this
   * instead of recomputing them for every unrelated note save.
   */
  get version(): number {
    return this.generation;
  }

  /**
   * Materialize the search index for a slice of entries and report whether the
   * whole list is warm.
   *
   * The index is built lazily so a rebuild does not pay for text most notes
   * never display, but that moved the whole cost onto the first keystroke in the
   * timeline search. Warming in small slices between frames puts the work back
   * off the critical path.
   */
  warmSearchText(budgetMs = 6): boolean {
    const started = Date.now();
    // Paths whose entry was replaced since the sweep last passed them. A sweep
    // cannot see a replacement that landed behind its cursor, so those are
    // warmed by path first; this is also what makes a single edited note cost
    // one entry instead of a full pass.
    if (this.coldPaths.size > 0) {
      for (const path of this.coldPaths) {
        this.coldPaths.delete(path);
        const entry = this.entries.get(path);
        if (entry) void entry.normalizedSearchText;
        if (Date.now() - started >= budgetMs) return false;
      }
    }
    const entries = this.getEntries();
    if (this.warmCursor >= entries.length) this.warmCursor = 0;
    if (entries.length === 0) return true;
    while (this.warmCursor < entries.length) {
      // Reading the property is what computes and memoizes it; an already warm
      // entry costs one closure call.
      void entries[this.warmCursor++].normalizedSearchText;
      if (Date.now() - started >= budgetMs) break;
    }
    const done = this.warmCursor >= entries.length;
    if (done) this.warmCursor = 0;
    return done;
  }

  private cancelSearchWarmup(): void {
    if (this.warmHandle === null) return;
    const host: any = typeof window !== 'undefined' ? window : undefined;
    if (this.warmKind === 'idle') host?.cancelIdleCallback?.(this.warmHandle);
    else host?.clearTimeout?.(this.warmHandle);
    this.warmHandle = null;
    this.warmKind = null;
  }

  private scheduleSearchWarmup(): void {
    if (this.warmHandle !== null) return;
    const host: any = typeof window !== 'undefined' ? window : undefined;
    if (!host) return;
    const idle = typeof host.requestIdleCallback === 'function';
    // A host without either scheduler (a minimal test window) simply keeps the
    // index lazy; the first search then pays for itself.
    if (!idle && typeof host.setTimeout !== 'function') return;
    const run = () => {
      this.warmHandle = null;
      this.warmKind = null;
      if (this.warmSearchText(6)) return;
      this.scheduleSearchWarmup();
    };
    if (idle) {
      this.warmHandle = host.requestIdleCallback(run, { timeout: 200 });
      this.warmKind = 'idle';
    } else {
      this.warmHandle = host.setTimeout(run, 16);
      this.warmKind = 'timeout';
    }
  }

  /**
   * Every indexed path, for the membership tests the overlay sync runs on each
   * workspace event. The set is derived from the sorted snapshot, so it is
   * rebuilt only when that snapshot changes.
   */
  getEntryPaths(): Set<string> {
    const entries = this.getEntries();
    if (!this.entryPaths || this.entryPaths.entries !== entries) {
      this.entryPaths = { entries, paths: new Set(entries.map((entry) => entry.path)) };
    }
    return this.entryPaths.paths;
  }

  /**
   * Entries whose date lies in `[from, to]` inclusive, in the index's sort order.
   * The sorted list is newest-first, so the range is contiguous and two binary
   * searches replace the full `.filter()` the calendar month cache used to run
   * over every note in the vault.
   */
  getEntriesInDateRange(from: string, to: string): JournalEntry[] {
    const entries = this.getEntries();
    // Dates are zero-padded ISO strings, so `<`/`>` order them the same way the
    // comparator does and the binary search does not need the slow collator.
    let low = 0;
    let high = entries.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (entries[middle].date > to) low = middle + 1;
      else high = middle;
    }
    const start = low;
    high = entries.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (entries[middle].date >= from) low = middle + 1;
      else high = middle;
    }
    return entries.slice(start, low);
  }

  /**
   * Keep the sorted list in step with a single-file change without re-sorting
   * it. A burst of file events used to cost one full `localeCompare` sort each,
   * because every event dropped the cache and `emit()` rebuilt it eagerly.
   *
   * `replacedPath` names a path the entry map is about to overwrite without the
   * array having been told — a rename onto an occupied path. The map keeps one
   * entry per path, so the array has to drop the one it already carries or the
   * path shows twice and survives a later delete.
   */
  private patchSorted(
    removed: JournalEntry | undefined,
    added: JournalEntry | undefined,
    replacedPath?: string,
  ): void {
    const current = this.sortedEntries;
    // A vault event for a path this index does not carry has nothing to patch,
    // and copying the snapshot for it made a bulk delete of unrelated files
    // cost one array copy per event.
    if (!current || (!removed && !added && replacedPath === undefined)) return;
    let next = current.slice();
    if (removed) {
      let index = sortedLowerBound(next, removed);
      if (next[index] !== removed) index = next.indexOf(removed);
      if (index >= 0) next.splice(index, 1);
    }
    if (replacedPath !== undefined) {
      next = next.filter((entry) => entry.path !== replacedPath);
    }
    if (added) next.splice(sortedLowerBound(next, added), 0, added);
    this.sortedEntries = Object.freeze(next) as JournalEntry[];
    // The path set was derived from the previous snapshot.
    this.entryPaths = null;
  }

  filter(filter: JournalFilter = {}): JournalEntry[] {
    return filterJournalEntries(this.getEntries(), filter);
  }

  /**
   * The mobile Dayline view waits for this once, while desktop keeps its eager
   * startup refresh. Concurrent open/render requests intentionally share it.
   */
  async ensureReady(settings: JournalIndexSettings): Promise<void> {
    if (this.initialized) {
      const key = JSON.stringify(resolveDailyNoteConfig(this.app, settings));
      if (this.dailyNoteConfigKey === key) return;
      if (this.configurationRefresh) {
        await this.configurationRefresh;
        if (this.dailyNoteConfigKey === key) return;
      }
      const refresh = this.refresh(settings);
      this.configurationRefresh = refresh;
      try {
        await refresh;
      } finally {
        if (this.configurationRefresh === refresh) this.configurationRefresh = null;
      }
      return;
    }
    if (!this.initializationPromise) {
      const initialize = async () => {
        // Do not report ready until a complete rebuild has committed.
        while (!this.initialized) await this.refresh(settings);
      };
      const promise = initialize();
      this.initializationPromise = promise;
      promise.finally(() => {
        if (this.initializationPromise === promise) this.initializationPromise = null;
      }).catch(() => undefined);
    }
    await this.initializationPromise;
  }

  async refresh(settings: JournalIndexSettings): Promise<void> {
    // Explicit settings refreshes must run in call order. Coalescing an
    // in-flight request would silently discard the newest configuration.
    const run = async () => {
      const token = ++this.refreshToken;
      const mutationToken = ++this.mutationToken;
      this.mutatedPaths.clear();
      try {
        let carry = await this.rebuild(settings, token, mutationToken);
        while (carry) {
          carry = await this.rebuild(settings, token, this.mutationToken, carry);
        }
        this.initialized = true;
      } finally {
        // A failed rebuild must not leave the index believing one is running,
        // or every later vault event would keep recording paths nobody reads.
        this.rebuilding = false;
        this.mutatedPaths.clear();
      }
    };
    const task = this.refreshQueue.then(run, run);
    this.refreshQueue = task.catch(() => undefined);
    await task;
  }

  async refreshFile(path: string, settings: JournalIndexSettings): Promise<void> {
    const normalizedPath = normalizeVaultPath(path);
    const previous = this.entries.get(normalizedPath);
    const sources = this.resolveSources(settings);
    if (!previous && !sourceForPath(normalizedPath, sources)) return;
    ++this.mutationToken;
    if (this.rebuilding) this.mutatedPaths.add(normalizedPath);
    this.coldPaths.add(normalizedPath);
    const token = ++this.nextFileRefreshToken;
    this.fileRefreshTokens.set(normalizedPath, token);
    const refreshToken = this.refreshToken;
    const file = this.app.vault.getAbstractFileByPath(normalizedPath);
    const diagnostics = new Map<string, JournalDiagnostic>();
    let entry: JournalEntry | null = null;
    if (file) {
      entry = await this.readEntry(file, sources, diagnostics);
    }
    if (refreshToken !== this.refreshToken || this.fileRefreshTokens.get(normalizedPath) !== token) return;
    this.currentSources = sources;
    if (entry) this.entries.set(entry.path, entry);
    else this.entries.delete(normalizedPath);
    this.patchSorted(previous, entry || undefined);
    this.diagnostics.delete(normalizedPath);
    const diagnostic = diagnostics.get(normalizedPath);
    if (diagnostic) this.diagnostics.set(normalizedPath, diagnostic);
    this.fileRefreshTokens.delete(normalizedPath);
    this.scheduleSearchWarmup();
    // Ignore Markdown changes outside configured journal sources. They never
    // affect indexed views and should not trigger a calendar/timeline redraw.
    if (entry || previous) this.emit({ type: 'file', previous, entry: entry || undefined });
  }

  removeFile(path: string): void {
    const normalizedPath = normalizeVaultPath(path);
    const previous = this.entries.get(normalizedPath);
    ++this.mutationToken;
    if (this.rebuilding) this.mutatedPaths.add(normalizedPath);
    this.coldPaths.delete(normalizedPath);
    // Dropping the key is what invalidates an in-flight read: it compares
    // against `undefined` and discards itself. Leaving the key behind grew this
    // map by one entry per removed file for the lifetime of the plugin.
    this.fileRefreshTokens.delete(normalizedPath);
    this.entries.delete(normalizedPath);
    this.patchSorted(previous, undefined);
    this.diagnostics.delete(normalizedPath);
    if (previous) this.emit({ type: 'file', previous });
  }

  renameFile(oldPath: string, newPath: string): void {
    const oldKey = normalizeVaultPath(oldPath);
    const newKey = normalizeVaultPath(newPath);
    ++this.mutationToken;
    if (this.rebuilding) {
      this.mutatedPaths.add(oldKey);
      this.mutatedPaths.add(newKey);
    }
    this.coldPaths.delete(oldKey);
    this.coldPaths.add(newKey);
    this.fileRefreshTokens.delete(oldKey);
    this.fileRefreshTokens.delete(newKey);
    const previous = this.entries.get(oldKey);
    // The destination may already hold an entry from a metadata event that
    // arrived before the rename, and the map overwrites it silently, so the
    // sorted snapshot has to be told the same thing. Only when there is an old
    // entry to move: with nothing to move the map keeps the destination, and
    // dropping it from the snapshot would hide a note that is still indexed.
    const replaced = previous && this.entries.has(newKey) ? newKey : undefined;
    this.entries.delete(oldKey);
    const entry = previous ? { ...previous, path: newKey } : undefined;
    if (entry) {
      const file = previous && this.entryFiles.get(previous);
      if (file) this.entryFiles.set(entry, file);
      this.entries.set(newKey, entry);
    }
    this.patchSorted(previous, entry, replaced);
    this.diagnostics.delete(oldKey);
    if (previous) this.emit({ type: 'file', previous, entry });
  }

  async detectSources(settings: JournalIndexSettings): Promise<{ files: number; noDate: string[]; fields: Record<string, number> }> {
    const sources = this.resolveSources(settings);
    const files = this.app.vault.getMarkdownFiles?.() ?? [];
    const noDate: string[] = [];
    const fields: Record<string, number> = {};
    for (const file of files) {
      const source = sourceForPath(file.path, sources);
      if (!source) continue;
      const cache = this.app.metadataCache.getFileCache(file);
      const frontmatter = asRecord(cache?.frontmatter);
      const resolved = resolveJournalDate(file.name, frontmatter, source.dateField,
        source.dailyNoteConfig && parseDailyNotePath(source.dailyNoteConfig, file.path));
      if (!resolved.date) noDate.push(file.path);
      const used = resolved.date
        ? (source.dateField && readField(frontmatter, source.dateField) !== undefined
          ? source.dateField
          : readField(frontmatter, 'date') !== undefined
            ? 'date'
            : readField(frontmatter, 'creationDate') !== undefined
              ? 'creationDate'
              : 'filename')
        : 'unrecognized';
      fields[used] = (fields[used] ?? 0) + 1;
    }
    return { files: files.filter((file: any) => sourceForPath(file.path, sources)).length, noDate, fields };
  }

  resolveSources(settings: JournalIndexSettings): IndexedSource[] {
    const configured = Array.isArray(settings.journalSources) ? settings.journalSources : [];
    const normalized = configured
      // A row without a path was never a valid source. The vault root is stored
      // as "/" and normalizes to an empty path below.
      .filter((source) => Boolean(source) && typeof source.path === 'string' && source.path.trim().length > 0)
      .map((source, index): JournalSource => ({
        ...source,
        id: source.id || `source-${index + 1}`,
        path: normalizeVaultPath(source.path),
        type: String(source.type) === 'daily' ? 'daily' : 'external',
      }))
      .filter((source) => source.enabled !== false);
    const explicitDaily = normalized.find((source) => source.type === 'daily');
    const config = resolveDailyNoteConfig(this.app, settings);
    const formatted = config.followDailyNotes || config.format !== 'YYYY-MM-DD';
    const daily: IndexedSource = formatted ? {
      ...DEFAULT_JOURNAL_SOURCES[0],
      ...explicitDaily,
      path: config.folder,
      dailyNoteConfig: config,
    } : explicitDaily ?? {
      ...DEFAULT_JOURNAL_SOURCES[0],
      // An explicit "/" is the vault root and normalizes to an empty path.
      // An unset folder keeps the default, as it did before.
      path: typeof settings.dailyFolder === 'string' && settings.dailyFolder.trim().length > 0
        ? normalizeVaultPath(settings.dailyFolder)
        : DEFAULT_JOURNAL_SOURCES[0].path,
    };
    const result = config.available ? [daily] : [];
    // A native source only claims formatted paths. An explicitly configured
    // external source in that same directory must retain its broader rules.
    const seenPaths = new Set(formatted ? [] : result.map((source) => source.path));
    for (const source of normalized) {
      if (source.type === 'daily' || seenPaths.has(source.path)) continue;
      seenPaths.add(source.path);
      result.push(source);
    }
    return result;
  }

  private async rebuild(
    settings: JournalIndexSettings,
    token: number,
    mutationToken: number,
    carry: RebuildCarry | null = null,
  ): Promise<RebuildCarry | null> {
    this.cancelSearchWarmup();
    this.warmCursor = 0;
    this.rebuilding = true;
    const configKey = JSON.stringify(resolveDailyNoteConfig(this.app, settings));
    const sources = this.resolveSources(settings);
    const sourcesKey = sourcesSignature(sources);
    const next = new Map<string, JournalEntry>();
    const diagnostics = new Map<string, JournalDiagnostic>();
    const files = this.app.vault.getMarkdownFiles?.() ?? [];
    // Resolve the owning source here instead of filtering with it and then
    // resolving it again inside `readEntry`. The filter below used to walk every
    // Markdown file in the vault with a full source match and throw the result
    // away, so a settings refresh paid for the whole vault twice.
    const candidates: { file: any; path: string; source: IndexedSource }[] = [];
    for (const file of files) {
      const path = normalizeVaultPath(file.path);
      const source = sourceForPath(path, sources);
      if (source) candidates.push({ file, path, source });
    }
    const done = new Set<string>();
    // A carry is only reusable while the source model it was read under still
    // holds, and only for paths this pass still considers candidates.
    if (carry && carry.sourcesKey === sourcesKey) {
      const candidatePaths = new Set(candidates.map((candidate) => candidate.path));
      for (const [path, entry] of carry.next) {
        if (candidatePaths.has(path) && !this.mutatedPaths.has(path)) { next.set(path, entry); done.add(path); }
      }
      for (const [path, diagnostic] of carry.diagnostics) {
        if (candidatePaths.has(path) && !this.mutatedPaths.has(path)) { diagnostics.set(path, diagnostic); done.add(path); }
      }
    }
    this.mutatedPaths.clear();
    let nextCandidate = 0;
    const readWorker = async () => {
      while (true) {
        if (token !== this.refreshToken || mutationToken !== this.mutationToken) return;
        const candidateIndex = nextCandidate++;
        if (candidateIndex >= candidates.length) return;
        const candidate = candidates[candidateIndex];
        if (done.has(candidate.path)) continue;
        const entry = await this.readEntryFor(candidate.file, candidate.path, candidate.source, diagnostics);
        if (entry) next.set(entry.path, entry);
      }
    };
    const workerCount = Math.min(JOURNAL_READ_CONCURRENCY, candidates.length);
    await Promise.all(Array.from({ length: workerCount }, () => readWorker()));
    if (token !== this.refreshToken || mutationToken !== this.mutationToken) {
      // Still rebuilding: keep the flag so the retry records what changed.
      return { next, diagnostics, sourcesKey };
    }
    this.currentSources = sources;
    this.dailyNoteConfigKey = configKey;
    this.entries.clear();
    for (const [path, entry] of next) this.entries.set(path, entry);
    // A full snapshot is authoritative for its settings. File reads that
    // started while it was building must not publish an older source model.
    this.fileRefreshTokens.clear();
    this.sortedEntries = null;
    this.diagnostics.clear();
    for (const [path, diagnostic] of diagnostics) this.diagnostics.set(path, diagnostic);
    this.rebuilding = false;
    this.coldPaths.clear();
    this.scheduleSearchWarmup();
    this.emit({ type: 'full' });
    return null;
  }

  private async readEntry(
    file: any,
    sources: IndexedSource[],
    diagnostics: Map<string, JournalDiagnostic>,
  ): Promise<JournalEntry | null> {
    const path = normalizeVaultPath(file.path);
    const source = sourceForPath(path, sources);
    if (!source) return null;
    return this.readEntryFor(file, path, source, diagnostics);
  }

  private async readEntryFor(
    file: any,
    path: string,
    source: IndexedSource,
    diagnostics: Map<string, JournalDiagnostic>,
  ): Promise<JournalEntry | null> {
    const cache = this.app.metadataCache.getFileCache(file);
    // Deep snapshot before the read below yields: Obsidian and the tests both
    // mutate the frontmatter object in place, and the field table, the tags and
    // the lazily built search record must all see the same version. A shallow
    // copy left nested weather and activity values shared with the live object.
    const frontmatter = cloneFrontmatter(asRecord(cache?.frontmatter));
    const keys = indexFrontmatter(frontmatter);
    const resolved = resolveJournalDate(file.name, frontmatter, source.dateField,
      source.dailyNoteConfig && parseDailyNotePath(source.dailyNoteConfig, path), keys);
    if (!resolved.date) {
      diagnostics.set(path, { path, reason: resolved.reason ?? 'missing-date' });
      return null;
    }

    let content = '';
    try {
      content = await this.app.vault.cachedRead(file);
    } catch (error) {
      diagnostics.set(path, { path, reason: 'read-failed', detail: String(error) });
    }
    let wikiTargets: Map<string, string> | undefined;
    const embeds = asRecord(cache).embeds;
    const embeddedLinks = Array.isArray(embeds)
      ? embeds.map((value: unknown) => {
        const embed = asRecord(value);
        const link = typeof embed.link === 'string' ? embed.link : '';
        // Keep attachments in their historical form for On This Day, but
        // retain rename-aware wikilinks for the gallery's cover action.
        if (typeof embed.original === 'string' && embed.original.startsWith('![[')) (wikiTargets ??= new Map()).set(link, embed.original.slice(1));
        return link;
      }).filter(Boolean)
      : [];
    const attachments = dedupeMediaLinks([
      ...embeddedLinks,
      ...mediaLinksFromValue(readField(frontmatter, 'media', keys)),
      ...mediaLinksFromValue(readField(frontmatter, 'photos', keys)),
    ]);
    const cover = mediaLinksFromValue(readField(frontmatter, 'cover', keys))[0];
    const favorite = isJournalFavorite(frontmatter);
    const uuid = firstString(readField(frontmatter, 'uuid', keys));
    const creationDate = firstString(readField(frontmatter, 'creationDate', keys));
    const modifiedDate = firstString(readField(frontmatter, 'modifiedDate', keys));
    const weather = asRecord(readField(frontmatter, '_calendar_weather', keys));
    const storedMood = this.getMood(path);
    const mood = storedMood === undefined ? moodFromFrontmatter(frontmatter, keys) : storedMood ?? undefined;
    const tags = parseJournalTags(frontmatter, content, Array.isArray(cache?.tags) ? cache.tags : []);
    const { title, explicitTitle } = titleFromContent(
      file.name,
      content,
      frontmatter,
      Array.isArray(cache?.headings) ? cache.headings : undefined,
      keys,
    );
    // Resolving a location reads six frontmatter fields, so compute it once and
    // hand the same value to the search record and the entry.
    const location = normalizeLocation(frontmatter, keys);
    const activity = readField(frontmatter, 'activity', keys);
    const weatherValue = Object.keys(weather).length > 0 ? weather : undefined;
    const entry: JournalEntry = {
      path,
      date: resolved.date,
      title,
      explicitTitle,
      excerpt: '',
      // Preserve the historical raw Markdown body for On This Day templates.
      searchText: content,
      sourceId: source.id,
      sourcePath: source.path,
      sourceType: source.type,
      sourceLabel: source.label,
      favorite,
      uuid,
      createdAt: creationDate,
      modifiedAt: modifiedDate ?? (file.stat?.mtime ? new Date(file.stat.mtime).toISOString() : undefined),
      location,
      attachments,
      media: mediaAttachmentsFromLinks(wikiTargets ? attachments.map(link => wikiTargets?.get(link) ?? link) : attachments, path),
      cover,
      tags,
      normalizedSearchText: '',
      activity,
      weather: weatherValue,
      mood,
      frontmatter,
    };

    // The excerpt and the search index are both whole-document passes, but only
    // the rendered page needs the excerpt and only a typed query needs the
    // index. Computing them eagerly made a rebuild cost O(vault x body length)
    // for text most notes never display, so they are resolved on first read and
    // memoized. Readers see plain properties either way.
    let excerptValue: string | null = null;
    let searchValue: string | null = null;
    Object.defineProperties(entry, {
      excerpt: {
        enumerable: true,
        configurable: true,
        get: () => (excerptValue ??= extractExcerpt(content) ?? ''),
        set: (value: string) => { excerptValue = value; },
      },
      normalizedSearchText: {
        enumerable: true,
        configurable: true,
        get: () => (searchValue ??= buildJournalSearchText({
          path,
          title,
          excerpt: entry.excerpt,
          body: content,
          sourceId: source.id,
          sourcePath: source.path,
          sourceType: source.type,
          sourceLabel: source.label,
          location,
          tags,
          activity,
          weather: weatherValue,
          uuid,
          frontmatter,
        })),
        set: (value: string) => { searchValue = value; },
      },
    });
    this.entryFiles.set(entry, file as object);
    return entry;
  }

  private emit(change: JournalIndexChange): void {
    this.generation++;
    const entries = this.getEntries();
    for (const listener of this.listeners) listener(entries, change);
  }
}

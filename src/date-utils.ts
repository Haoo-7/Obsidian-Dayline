const DATE_FILENAME = /^(\d{4})-(\d{2})-(\d{2})\.md$/;
const DATE_PREFIX = /^(\d{4})-(\d{2})-(\d{2})(?=$|[ _-])/;

export interface DiaryDate {
  year: number;
  month: number;
  day: number;
  date: string;
}

export function parseDiaryDate(filename: string): DiaryDate | null {
  const match = DATE_FILENAME.exec(filename);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) return null;

  return { year, month, day, date: `${match[1]}-${match[2]}-${match[3]}` };
}

export function parseDateString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})(?=$|T|[ _])/.exec(trimmed);
  if (!match) return null;
  const date = parseDiaryDate(`${match[1]}-${match[2]}-${match[3]}.md`);
  return date?.date ?? null;
}

export function parseDateFromFilename(filename: string): string | null {
  const basename = filename.split(/[\\/]/).pop() ?? filename;
  const stem = basename.replace(/\.md$/i, '');
  const match = DATE_PREFIX.exec(stem);
  if (!match) return null;
  return parseDiaryDate(`${match[1]}-${match[2]}-${match[3]}.md`)?.date ?? null;
}

export function normalizeVaultPath(path: string): string {
  // Most vault paths are already normalized. The four replacements below are
  // no-ops for them, but each still allocates a string and runs a regex, and
  // this function is called several times per file per index rebuild.
  if (
    !path.includes('\\')
    && !path.includes('//')
    && !path.endsWith('/')
    && path.charCodeAt(0) !== 47 /* "/" */
    && !path.startsWith('./')
  ) return path;
  return path.replace(/\\/g, '/').replace(/^\.?\//, '').replace(/\/{2,}/g, '/').replace(/\/$/, '');
}

/**
 * Whether `path` lives in `folder`. An empty folder is the vault root, which
 * contains only the files directly at the top level: treating it as a prefix
 * would make a root source claim every note in the vault.
 */
export function isPathInFolder(path: string, folder: string): boolean {
  const normalizedPath = normalizeVaultPath(path);
  const normalizedFolder = normalizeVaultPath(folder);
  if (normalizedFolder.length === 0) return normalizedPath.length > 0 && !normalizedPath.includes('/');
  return normalizedPath === normalizedFolder || normalizedPath.startsWith(`${normalizedFolder}/`);
}

/**
 * Join a vault-relative folder and a file name. An empty folder is the vault
 * root, so the name is already vault-relative and no leading slash is added.
 */
export function joinVaultPath(folder: string | null | undefined, name: string): string {
  const normalizedFolder = typeof folder === 'string' ? normalizeVaultPath(folder) : '';
  return normalizedFolder.length > 0 ? `${normalizedFolder}/${name}` : name;
}

/**
 * The folder holding a vault file. A root-level file has no parent, so the
 * result is empty instead of a slice from lastIndexOf (which would turn
 * "note.md" into "note.m").
 */
export function parentVaultPath(path: string): string {
  const normalized = normalizeVaultPath(String(path ?? ''));
  const index = normalized.lastIndexOf('/');
  return index > 0 ? normalized.slice(0, index) : '';
}

export function formatDate(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

export function formatDateParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// Constructing an `Intl.DateTimeFormat` initializes an ICU formatter, which is
// far more expensive than formatting with one. "Today" and the clock parts are
// read on every calendar and timeline render, so keep one formatter per zone.
const DATE_FORMATTERS = new Map<string, Intl.DateTimeFormat>();
const CLOCK_FORMATTERS = new Map<string, Intl.DateTimeFormat>();

function dateFormatterFor(timezone: string): Intl.DateTimeFormat {
  let formatter = DATE_FORMATTERS.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    DATE_FORMATTERS.set(timezone, formatter);
  }
  return formatter;
}

function clockFormatterFor(timezone: string): Intl.DateTimeFormat {
  let formatter = CLOCK_FORMATTERS.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    CLOCK_FORMATTERS.set(timezone, formatter);
  }
  return formatter;
}

export function formatDateInTimeZone(date: Date, timezone = 'auto'): string {
  if (timezone && timezone !== 'auto') {
    try {
      const parts = dateFormatterFor(timezone).formatToParts(date);
      const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
      if (values.year && values.month && values.day) return `${values.year}-${values.month}-${values.day}`;
    } catch {
      // Invalid timezone settings fall back to the host local date.
    }
  }
  return formatDate(date);
}

export function getTodayDate(timezone = 'auto', now = new Date()): string {
  return formatDateInTimeZone(now, timezone);
}

export function getClockPartsInTimeZone(
  date: Date,
  timezone = 'auto',
): { hour: number; minute: number } {
  if (!timezone || timezone === 'auto') {
    return { hour: date.getHours(), minute: date.getMinutes() };
  }
  try {
    const parts = clockFormatterFor(timezone).formatToParts(date);
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return { hour: Number(values.hour), minute: Number(values.minute) };
  } catch {
    return { hour: date.getHours(), minute: date.getMinutes() };
  }
}

export function monthKey(year: number, month: number): string {
  return `${year}-${month}`;
}

export function imageBasename(link: string): string {
  const slash = link.lastIndexOf('/') >= link.lastIndexOf('\\')
    ? link.lastIndexOf('/')
    : link.lastIndexOf('\\');
  const filename = slash >= 0 ? link.slice(slash + 1) : link;
  const pipe = filename.indexOf('|');
  return pipe >= 0 ? filename.slice(0, pipe) : filename;
}

// The date-prefix pattern is rebuilt for every attachment of every day in a
// month, but there are only as many distinct dates as the visible grid holds.
const DATE_PREFIX_PATTERNS = new Map<string, RegExp>();
const DATE_PREFIX_PATTERN_LIMIT = 512;

export function matchesDatePrefixedImage(link: string, date: string): boolean {
  const basename = imageBasename(link);
  if (basename === date) return true;
  let pattern = DATE_PREFIX_PATTERNS.get(date);
  if (!pattern) {
    pattern = new RegExp(`^${date.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[ _-])`);
    if (DATE_PREFIX_PATTERNS.size >= DATE_PREFIX_PATTERN_LIMIT) DATE_PREFIX_PATTERNS.clear();
    DATE_PREFIX_PATTERNS.set(date, pattern);
  }
  return pattern.test(basename);
}

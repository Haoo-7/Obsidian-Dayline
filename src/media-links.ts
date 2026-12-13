import type { MediaAttachment, MediaKind } from './types';

export const IMAGE_EXTENSIONS = [
  'jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic', 'heif', 'tiff', 'tif', 'bmp',
];
export const VIDEO_EXTENSIONS = ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'ogv', '3gp'];
export const AUDIO_EXTENSIONS = ['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'oga', 'opus'];
export const MEDIA_EXTENSIONS = [...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS];

// Membership tests run once per embedded link per indexed note, and a link is
// classified several times across indexing, filtering and rendering. Hash
// lookups keep that constant instead of walking an 11/7/8-element array.
const IMAGE_EXTENSION_SET: ReadonlySet<string> = new Set(IMAGE_EXTENSIONS);
const VIDEO_EXTENSION_SET: ReadonlySet<string> = new Set(VIDEO_EXTENSIONS);
const AUDIO_EXTENSION_SET: ReadonlySet<string> = new Set(AUDIO_EXTENSIONS);

const WIKILINK = /^!?\[\[([\s\S]*?)\]\]$/;
const EXTERNAL_URL = /^https?:\/\//i;
const QUERY_OR_HASH = /[?#]/;
const AUTHORITY_END = /[/\\?#]/;

function decode(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

/**
 * Normalization is a pure function of the raw link, and the same link is
 * normalized repeatedly: once per dedupe pass, once per classification, once
 * per external check, and again on every filter and render. A bounded map of
 * raw -> normalized keeps the repeats off the regex path without retaining an
 * unbounded vault's worth of strings.
 */
const NORMALIZED_LINK_CACHE = new Map<string, string>();
const NORMALIZED_LINK_CACHE_LIMIT = 8192;
/**
 * Insertion order as a fixed-length ring. Evicting with `keys().next()` on a
 * full map that misses every time turned a linear pass into 3x the baseline
 * cost; a cursor into a preallocated array removes the iterator and the
 * head-of-map lookup from the miss path.
 */
const NORMALIZED_LINK_RING: string[] = new Array(NORMALIZED_LINK_CACHE_LIMIT);
let normalizedLinkCursor = 0;

function normalizeMediaLinkUncached(trimmed: string, original: string): string {
  let link = trimmed;
  const wikilink = WIKILINK.exec(link);
  if (wikilink) link = wikilink[1];
  else if (link.startsWith('!')) link = link.slice(1).trim();

  // Obsidian uses `|width` and `|alias` after the target. The target itself
  // can contain URL query parameters, so only split the wikilink form here.
  if (wikilink || original.startsWith('[[') || original.startsWith('![[')) {
    link = link.split('|', 1)[0];
  }
  const normalized = link.trim();
  // Keep external URLs byte-for-byte intact. Decoding the complete URL can
  // change its meaning (`%2F`, signed query values, or a CDN cache key).
  return EXTERNAL_URL.test(normalized) ? normalized : decode(normalized);
}

/**
 * Normalize Obsidian wikilinks and Markdown embed values without resolving them.
 * This deliberately leaves remote URLs intact so the browser can display images.
 */
export function normalizeMediaLink(value: unknown): string {
  if (typeof value !== 'string') return '';
  const original = value.trim();
  if (!original) return '';
  // A bare path without percent escapes survives every normalization step
  // unchanged. Keep it out of the ring even when scanning an entire vault.
  if (!original.startsWith('!') && !original.startsWith('[[') && !original.includes('%')) return original;

  const cached = NORMALIZED_LINK_CACHE.get(original);
  if (cached !== undefined) return cached;

  const normalized = normalizeMediaLinkUncached(original, original);
  if (NORMALIZED_LINK_CACHE.size >= NORMALIZED_LINK_CACHE_LIMIT) {
    NORMALIZED_LINK_CACHE.delete(NORMALIZED_LINK_RING[normalizedLinkCursor]);
  }
  NORMALIZED_LINK_RING[normalizedLinkCursor] = original;
  normalizedLinkCursor = (normalizedLinkCursor + 1) % NORMALIZED_LINK_CACHE_LIMIT;
  NORMALIZED_LINK_CACHE.set(original, normalized);
  return normalized;
}

/**
 * The pathname of an `http(s)` link, matching `new URL(link).pathname` without
 * constructing a URL object. WHATWG URL parsing treats `\` as a path separator
 * for special schemes and ends the authority at the first separator, so both
 * characters have to be considered here.
 */
function httpPathname(link: string): string {
  // The authority starts after `://`. Searching from index 0 would stop at the
  // scheme's own slashes and read `https://example.mov?x=1` as a path, turning
  // a bare host into a `.mov` filename.
  const schemeEnd = link.indexOf('://');
  const relative = link.slice(schemeEnd >= 0 ? schemeEnd + 3 : 0);
  // Degenerate forms — an empty authority, extra slashes, backslashes — follow
  // WHATWG rules that are cheaper to delegate than to reimplement correctly.
  if (relative.startsWith('/') || relative.includes('\\')) {
    try {
      return new URL(link).pathname;
    } catch {
      // An unparseable URL keeps the raw link, exactly as before.
      return link;
    }
  }
  const separator = relative.search(AUTHORITY_END);
  if (separator < 0) return '/';
  const first = relative[separator];
  if (first === '?' || first === '#') return '/';
  return relative.slice(separator).replace(/\\/g, '/');
}

function extensionFromLink(link: string): string {
  let path = link;
  if (EXTERNAL_URL.test(link)) path = httpPathname(link);
  const queryStart = path.search(QUERY_OR_HASH);
  if (queryStart >= 0) path = path.slice(0, queryStart);
  const separator = path.lastIndexOf('/') >= path.lastIndexOf('\\')
    ? path.lastIndexOf('/')
    : path.lastIndexOf('\\');
  const filename = separator >= 0 ? path.slice(separator + 1) : path;
  const dot = filename.lastIndexOf('.');
  return dot >= 0 ? filename.slice(dot + 1).toLowerCase() : '';
}

function kindFromExtension(extension: string): MediaKind {
  if (!extension) return 'unknown';
  if (IMAGE_EXTENSION_SET.has(extension)) return 'image';
  if (VIDEO_EXTENSION_SET.has(extension)) return 'video';
  if (AUDIO_EXTENSION_SET.has(extension)) return 'audio';
  return 'unknown';
}

export function classifyMediaLink(value: unknown): { kind: MediaKind; extension?: string } {
  const normalized = normalizeMediaLink(value);
  const extension = extensionFromLink(normalized);
  const kind = kindFromExtension(extension);
  // An empty extension is reported as "no extension" rather than as an empty
  // one, which is what callers comparing against `undefined` expect.
  return extension ? { kind, extension } : { kind };
}

export function isExternalMediaLink(value: unknown): boolean {
  return EXTERNAL_URL.test(normalizeMediaLink(value));
}

export function isDisplayableMedia(attachment: Pick<MediaAttachment, 'kind'>): boolean {
  return attachment.kind === 'image' || attachment.kind === 'video' || attachment.kind === 'audio';
}

export function createMediaAttachment(value: unknown, sourcePath = ''): MediaAttachment | null {
  const link = typeof value === 'string' ? value.trim() : '';
  // One normalization feeds the classification and the external check. The
  // previous chain re-ran the whole regex/decode pipeline three times.
  const normalizedLink = normalizeMediaLink(value);
  if (!link || !normalizedLink) return null;
  const extension = extensionFromLink(normalizedLink);
  const attachment: MediaAttachment = {
    link,
    normalizedLink,
    sourcePath,
    kind: kindFromExtension(extension),
    external: EXTERNAL_URL.test(normalizedLink),
  };
  if (extension) attachment.extension = extension;
  return attachment;
}

export function mediaAttachmentsFromLinks(values: unknown[], sourcePath = ''): MediaAttachment[] {
  const result: MediaAttachment[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const attachment = createMediaAttachment(value, sourcePath);
    if (!attachment) continue;
    const key = attachment.normalizedLink;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(attachment);
  }
  return result;
}

export function mediaLinksFromValue(value: unknown): string[] {
  if (typeof value === 'string') return value.trim() ? [value] : [];
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item === 'string') return item.trim() ? [item] : [];
    if (!item || typeof item !== 'object') return [];
    const record = item as Record<string, unknown>;
    return [record.link, record.url, record.path]
      .filter((candidate): candidate is string => typeof candidate === 'string' && candidate.trim().length > 0);
  });
}

export function dedupeMediaLinks(values: unknown[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const link = value.trim();
    const normalized = normalizeMediaLink(link);
    if (!normalized) continue;
    const key = normalized;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(link);
  }
  return result;
}

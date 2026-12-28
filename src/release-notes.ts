import type { DisplayLanguage } from './i18n';
import { compareVersions, parseVersion } from './plugin-update-check';
import { SUPPORT_REPOSITORY_URL } from './settings-support';

export const RELEASE_NOTES_VERSION_KEY = 'lastShownReleaseNotesVersion';
export const RELEASE_NOTES_LOCAL_STORAGE_KEY = 'dayline-journal:last-shown-release-notes-version';

/** Grace period after `onLayoutReady` so Obsidian Sync can land `data.json` first. */
export const RELEASE_NOTES_START_DELAY_MS = 1200;
/** Upper bound on versions rendered at once when someone upgrades after a long gap. */
export const RELEASE_NOTES_MAX_AUTO_VERSIONS = 5;

export type ReleaseNotesSectionKind =
  | 'added'
  | 'changed'
  | 'fixed'
  | 'performance'
  | 'removed'
  | 'branding';

export const RELEASE_NOTES_SECTION_ORDER: readonly ReleaseNotesSectionKind[] = [
  'added',
  'changed',
  'fixed',
  'performance',
  'removed',
  'branding',
];

/** Map every `###` heading label used in CHANGELOG.md onto a user-facing kind. */
const SECTION_KIND_BY_LABEL: Record<string, ReleaseNotesSectionKind> = {
  added: 'added',
  新增: 'added',
  功能: 'added',
  'also included': 'added',
  changed: 'changed',
  改动: 'changed',
  变更: 'changed',
  improved: 'changed',
  改进: 'changed',
  优化: 'changed',
  fixed: 'fixed',
  修复: 'fixed',
  performance: 'performance',
  性能: 'performance',
  removed: 'removed',
  移除: 'removed',
  branding: 'branding',
  品牌: 'branding',
};

/** Localized section headings when a note is shown in another language's UI. */
export const RELEASE_NOTES_SECTION_TITLES: Record<DisplayLanguage, Record<ReleaseNotesSectionKind, string>> = {
  en: { added: 'Added', changed: 'Changed', fixed: 'Fixed', performance: 'Performance', removed: 'Removed', branding: 'Branding' },
  zh: { added: '新增', changed: '改动', fixed: '修复', performance: '性能', removed: '移除', branding: '品牌' },
  'zh-tw': { added: '新增', changed: '變更', fixed: '修復', performance: '效能', removed: '移除', branding: '品牌' },
  ja: { added: '追加', changed: '変更', fixed: '修正', performance: 'パフォーマンス', removed: '削除', branding: 'ブランド' },
  ko: { added: '추가됨', changed: '변경됨', fixed: '수정됨', performance: '성능', removed: '제거됨', branding: '브랜딩' },
  fr: { added: 'Ajouté', changed: 'Modifié', fixed: 'Corrigé', performance: 'Performance', removed: 'Supprimé', branding: 'Identité' },
  de: { added: 'Neu', changed: 'Geändert', fixed: 'Behoben', performance: 'Leistung', removed: 'Entfernt', branding: 'Branding' },
  es: { added: 'Añadido', changed: 'Cambiado', fixed: 'Corregido', performance: 'Rendimiento', removed: 'Eliminado', branding: 'Marca' },
  ru: { added: 'Добавлено', changed: 'Изменено', fixed: 'Исправлено', performance: 'Производительность', removed: 'Удалено', branding: 'Бренд' },
};

export interface ReleaseNotesSection {
  readonly kind: ReleaseNotesSectionKind;
  readonly markdown: string;
}

export interface ReleaseNotesPart {
  /** Canonical `x.y.z` version without `v`. */
  readonly version: string;
  readonly date: string;
  readonly language: 'en' | 'zh';
  readonly intro: string;
  readonly sections: readonly ReleaseNotesSection[];
}

export type AutoShowDecision =
  | { action: 'show'; fromVersion: string | null; toVersion: string }
  | { action: 'mark'; version: string }
  | { action: 'skip' };

export interface RenderedReleaseNotes {
  found: boolean;
  /** Versions rendered (newest first). */
  versions: string[];
  markdown: string;
  /** True when a jump upgrade was capped to `maxVersions`. */
  truncated: boolean;
}

interface RawChunk {
  version: string;
  date: string;
  heading: string;
  body: string;
}

function normalizeMarkdown(markdown: unknown): string {
  return typeof markdown === 'string' ? markdown.replace(/\r\n?/g, '\n') : '';
}

function sectionKindOf(title: string): ReleaseNotesSectionKind | null {
  const trimmed = title.trim();
  const direct = SECTION_KIND_BY_LABEL[trimmed] ?? SECTION_KIND_BY_LABEL[trimmed.toLowerCase()];
  if (direct) return direct;
  if (/^also included\b/i.test(trimmed) || /^从\s*\d+(?:\.\d+){0,2}\s*升级还可体验/.test(trimmed)) {
    return 'added';
  }
  return null;
}

function hasHan(text: string): boolean {
  return /[一-鿿]/.test(text);
}

interface FenceState {
  char: '`' | '~';
  length: number;
}

const FENCE_OPEN_RE = /^\s*(`{3,}|~{3,})(.*)$/;

function updateFence(state: FenceState | null, line: string): FenceState | null {
  if (state) {
    const match = /^\s*(`{3,}|~{3,})\s*$/.exec(line);
    if (match && match[1][0] === state.char && match[1].length >= state.length) return null;
    return state;
  }
  const match = FENCE_OPEN_RE.exec(line);
  if (!match) return null;
  const run = match[1];
  // Info strings for backtick fences cannot contain backticks.
  if (run[0] === '`' && match[2].includes('`')) return null;
  return { char: run[0] as '`' | '~', length: run.length };
}

/** Split on lines matching `predicate` outside fenced code blocks. */
function splitOutsideFences(text: string, predicate: (line: string) => boolean): string[] {
  const segments: string[] = [];
  let current: string[] = [];
  let fence: FenceState | null = null;
  for (const line of text.split('\n')) {
    if (!fence && predicate(line)) {
      segments.push(current.join('\n'));
      current = [];
      continue;
    }
    current.push(line);
    fence = updateFence(fence, line);
  }
  segments.push(current.join('\n'));
  return segments;
}

/** Splits `CHANGELOG.md` into `##` blocks outside fenced code blocks. */
function splitRawChunks(markdown: string): RawChunk[] {
  const chunks: RawChunk[] = [];
  let heading: string | null = null;
  let bodyLines: string[] = [];
  let fence: FenceState | null = null;

  const flush = () => {
    if (heading === null) return;
    const versionMatch = /^v?(\d+\.\d+\.\d+)(?:\s|[（(]|$)/i.exec(heading);
    const parsed = versionMatch ? parseVersion(versionMatch[1]) : null;
    if (parsed) {
      const dateMatch = /(\d{4}-\d{2}-\d{2})/.exec(heading);
      chunks.push({
        version: parsed.join('.'),
        date: dateMatch ? dateMatch[1] : '',
        heading,
        body: bodyLines.join('\n'),
      });
    }
  };

  for (const line of markdown.split('\n')) {
    const h2 = !fence ? /^##[ \t]+(.+?)[ \t]*$/.exec(line) : null;
    if (h2) {
      flush();
      heading = h2[1];
      bodyLines = [];
      continue;
    }
    if (heading !== null) bodyLines.push(line);
    fence = updateFence(fence, line);
  }
  flush();
  return chunks;
}

/**
 * Parse one language half separated by `---`:
 * keep the intro paragraph and user-facing `###` sections only; skip
 * `Verification`, `Release assets`, `Notes` and their Chinese equivalents.
 * When a legacy release omits the `---` between English and Chinese halves
 * (e.g. `1.0.0`), splits at the first recognized heading of the other language.
 */
function parseLanguageHalf(segment: string): {
  language: 'en' | 'zh' | null;
  intro: string;
  sections: ReleaseNotesSection[];
  restSegment: string | null;
} {
  const lines = segment.split('\n');
  const introLines: string[] = [];
  const sections = new Map<ReleaseNotesSectionKind, string[]>();
  let currentKind: ReleaseNotesSectionKind | null = null;
  let currentLines: string[] = [];
  let seenHeading = false;
  let primaryLanguage: 'en' | 'zh' | null = null;
  let introLanguage: 'en' | 'zh' | null = null;
  let introHasList = false;
  let fence: FenceState | null = null;
  let restSegment: string | null = null;

  const flush = () => {
    if (currentKind) {
      const body = currentLines.join('\n').trim();
      if (body) {
        const list = sections.get(currentKind) ?? [];
        list.push(body);
        sections.set(currentKind, list);
      }
    }
    currentKind = null;
    currentLines = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const wasInFence = fence !== null;
    fence = updateFence(fence, line);
    const inCode = wasInFence || fence !== null;
    const h3 = !inCode ? /^###[ \t]+(.+?)[ \t]*$/.exec(line) : null;
    if (h3) {
      const title = h3[1].trim();
      const kind = sectionKindOf(title);
      if (kind) {
        const titleLanguage = hasHan(title) ? 'zh' : 'en';
        // 1.0.0 has an untitled English list immediately before 功能.
        // Otherwise the heading outranks examples in the introduction.
        const legacyList = !primaryLanguage && introHasList && introLanguage === 'en' && title === '功能';
        if (legacyList || (primaryLanguage && titleLanguage !== primaryLanguage)) {
          restSegment = lines.slice(index).join('\n');
          break;
        }
        primaryLanguage = titleLanguage;
      }
      flush();
      seenHeading = true;
      currentKind = kind;
      continue;
    }
    if (!inCode && /^#{1,6}\s+/.test(line)) {
      flush();
      seenHeading = true;
      continue;
    }
    if (!seenHeading) {
      introLines.push(line);
      if (!inCode && line.trim()) {
        introLanguage ??= hasHan(line) ? 'zh' : 'en';
        if (/^\s*[-*+]\s/.test(line)) introHasList = true;
      }
    } else if (currentKind) {
      currentLines.push(line);
    }
  }
  flush();

  const intro = introLines.join('\n').trim();
  const sectionList: ReleaseNotesSection[] = [];
  for (const kind of RELEASE_NOTES_SECTION_ORDER) {
    const list = sections.get(kind);
    if (list?.length) sectionList.push({ kind, markdown: list.join('\n\n') });
  }
  if (!intro && !sectionList.length) return { language: null, intro: '', sections: [], restSegment };
  return { language: primaryLanguage ?? introLanguage, intro, sections: sectionList, restSegment };
}

function parseLanguageSegments(segment: string) {
  const parsedSegments: ReturnType<typeof parseLanguageHalf>[] = [];
  let remaining: string | null = segment;
  while (remaining !== null) {
    const parsed = parseLanguageHalf(remaining);
    if (parsed.intro || parsed.sections.length) parsedSegments.push(parsed);
    remaining = parsed.restSegment;
  }
  return parsedSegments;
}

/**
 * Parse `CHANGELOG.md` into per-version, per-language parts ordered newest first.
 * Handles all three layouts in repo history: `---`-separated halves under one
 * `##`, two `##` blocks per version (including fullwidth parentheses), and
 * English-only releases. Duplicate halves of the same language are merged.
 */
export function parseReleaseNotesChangelog(markdown: string): ReleaseNotesPart[] {
  const byVersion = new Map<string, { date: string; halves: Record<'en' | 'zh', { intro: string[]; sections: Map<ReleaseNotesSectionKind, string[]> }> }>();

  for (const chunk of splitRawChunks(normalizeMarkdown(markdown))) {
    let entry = byVersion.get(chunk.version);
    if (!entry) {
      entry = {
        date: chunk.date,
        halves: {
          en: { intro: [], sections: new Map() },
          zh: { intro: [], sections: new Map() },
        },
      };
      byVersion.set(chunk.version, entry);
    } else if (!entry.date && chunk.date) {
      entry.date = chunk.date;
    }
    let language: 'en' | 'zh' = hasHan(chunk.heading) ? 'zh' : 'en';
    splitOutsideFences(chunk.body, (line) => /^---[ \t]*$/.test(line)).forEach((segment) => {
      parseLanguageSegments(segment).forEach((parsed) => {
        // A code-only continuation inherits the preceding language.
        language = parsed.language ?? language;
        const half = entry.halves[language];
        if (parsed.intro) half.intro.push(parsed.intro);
        for (const section of parsed.sections) {
          const list = half.sections.get(section.kind) ?? [];
          list.push(section.markdown);
          half.sections.set(section.kind, list);
        }
      });
    });
  }

  const parts: ReleaseNotesPart[] = [];
  for (const [version, entry] of byVersion) {
    for (const language of ['en', 'zh'] as const) {
      const half = entry.halves[language];
      const sections: ReleaseNotesSection[] = [];
      for (const kind of RELEASE_NOTES_SECTION_ORDER) {
        const list = half.sections.get(kind);
        if (list?.length) sections.push({ kind, markdown: list.join('\n\n') });
      }
      const intro = half.intro.join('\n\n').trim();
      if (!intro && !sections.length) continue;
      parts.push({ version, date: entry.date, language, intro, sections });
    }
  }
  parts.sort((a, b) => compareVersions(b.version, a.version));
  return parts;
}

/** Languages that read the Chinese notes; every other UI language reads English. */
export function prefersChineseReleaseNotes(displayLanguage: DisplayLanguage): boolean {
  return displayLanguage === 'zh' || displayLanguage === 'zh-tw';
}

function validVersion(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = parseVersion(value);
  return parsed ? parsed.join('.') : null;
}

/** High-water mark across synced `data.json` and device-local storage. */
export function higherShownVersion(synced: unknown, local: unknown): string | null {
  const a = validVersion(synced);
  const b = validVersion(local);
  if (a && b) return compareVersions(a, b) >= 0 ? a : b;
  return a ?? b;
}

/**
 * Decide what the update dialog should do on startup.
 *
 * - Fresh install (no `data.json`): mark the version silently so the first-run
 *   onboarding tour is not competing with a changelog modal.
 * - Upgrade from an install with no marker yet: show only the current version's
 *   notes (never dump 30 historical releases on a user updating from 2.12).
 * - Later upgrades: show every version in `(lastShown, current]`.
 * - Downgrades, same-version reloads, and disabled auto-display never open it.
 *   Disabled auto-display advances the marker so re-enabling starts fresh.
 */
export function resolveAutoShowDecision(options: {
  currentVersion: string;
  lastShownVersion?: unknown;
  localLastShownVersion?: unknown;
  enabled: boolean;
  hasPersistedSettings: boolean;
}): AutoShowDecision {
  const current = validVersion(options.currentVersion);
  if (!current) return { action: 'skip' };
  const lastShown = higherShownVersion(options.lastShownVersion, options.localLastShownVersion);

  // No persisted `data.json` means a fresh install (or a wiped config): never
  // auto-popup even if a device-local marker from an older install survives.
  if (!options.hasPersistedSettings) {
    if (lastShown && compareVersions(current, lastShown) <= 0) return { action: 'skip' };
    return { action: 'mark', version: current };
  }

  if (!lastShown) {
    if (!options.enabled) return { action: 'mark', version: current };
    return { action: 'show', fromVersion: null, toVersion: current };
  }

  if (compareVersions(current, lastShown) <= 0) return { action: 'skip' };
  if (!options.enabled) return { action: 'mark', version: current };
  return { action: 'show', fromVersion: lastShown, toVersion: current };
}

/**
 * Turn prose issue references ("Fixes #4.", "修复 #4") into GitHub links before
 * Obsidian's tag parser turns `#4。` into a vault tag pill. Color hex values
 * like `#123` in prose are left untouched because only explicit verbs match.
 */
export function linkifyIssueReferences(markdown: string, repositoryUrl: string = SUPPORT_REPOSITORY_URL): string {
  const linkifyPlain = (text: string) => text.replace(
    /(\b(?:[Ff]ix(?:es|ed)?|[Cc]loses?|[Rr]esolves?)\s+|(?:修复|解决|关闭)\s*)#(\d+)(?!\d)(?!\]\()/g,
    (_match, prefix: string, issueNumber: string) => `${prefix}[#${issueNumber}](${repositoryUrl}/issues/${issueNumber})`,
  );

  const linkifyLine = (line: string): string => {
    let result = '';
    let cursor = 0;
    while (cursor < line.length) {
      if (line[cursor] !== '`') {
        const next = line.indexOf('`', cursor);
        const end = next === -1 ? line.length : next;
        result += linkifyPlain(line.slice(cursor, end));
        cursor = end;
        continue;
      }
      let openEnd = cursor;
      while (openEnd < line.length && line[openEnd] === '`') openEnd += 1;
      const delimiterLength = openEnd - cursor;
      let closeStart = -1;
      let scan = openEnd;
      while (scan < line.length) {
        if (line[scan] !== '`') { scan += 1; continue; }
        let closeEnd = scan;
        while (closeEnd < line.length && line[closeEnd] === '`') closeEnd += 1;
        if (closeEnd - scan === delimiterLength) { closeStart = scan; break; }
        scan = closeEnd;
      }
      if (closeStart === -1) {
        result += linkifyPlain(line.slice(cursor, openEnd));
        cursor = openEnd;
      } else {
        result += line.slice(cursor, closeStart + delimiterLength);
        cursor = closeStart + delimiterLength;
      }
    }
    return result;
  };

  let fence: FenceState | null = null;
  return markdown.split('\n').map((line) => {
    const nextFence = updateFence(fence, line);
    if (nextFence || fence) {
      fence = nextFence;
      return line;
    }
    return linkifyLine(line);
  }).join('\n');
}

function localizePartMarkdown(part: ReleaseNotesPart, displayLanguage: DisplayLanguage): string {
  const titles = RELEASE_NOTES_SECTION_TITLES[displayLanguage] ?? RELEASE_NOTES_SECTION_TITLES.en;
  const blocks: string[] = [];
  if (part.intro.trim()) blocks.push(part.intro.trim());
  for (const section of part.sections) {
    if (!section.markdown.trim()) continue;
    blocks.push(`### ${titles[section.kind] ?? section.kind}\n\n${section.markdown.trim()}`);
  }
  return linkifyIssueReferences(blocks.join('\n\n'));
}

/**
 * Build the Markdown body for `(fromVersion, toVersion]`, or just the latest
 * version at or below `toVersion` when `fromVersion` is null. Picks Chinese
 * notes for `zh`/`zh-tw` UIs (falling back to English when a release was not
 * translated), English for every other UI language (with localized headings).
 */
export function buildReleaseNotesMarkdown(
  parts: readonly ReleaseNotesPart[],
  options: {
    fromVersion: string | null;
    toVersion: string;
    displayLanguage: DisplayLanguage;
    maxVersions?: number;
    /** When `fromVersion` is null, render up to this many recent versions instead of only one. */
    recentVersions?: number;
  },
): RenderedReleaseNotes {
  const toVersion = validVersion(options.toVersion) ?? options.toVersion;
  const fromVersion = options.fromVersion ? validVersion(options.fromVersion) : null;
  const preferZh = prefersChineseReleaseNotes(options.displayLanguage);

  const versionSet = new Set<string>();
  for (const part of parts) {
    if (compareVersions(part.version, toVersion) > 0) continue;
    if (fromVersion && compareVersions(part.version, fromVersion) <= 0) continue;
    versionSet.add(part.version);
  }

  let orderedVersions = Array.from(versionSet).sort((a, b) => compareVersions(b, a));
  // Single-version view: the target version itself, or when that build has no
  // changelog entry yet, the newest documented version below it.
  const singleVersionAuto = fromVersion === null && options.recentVersions === undefined;
  if (singleVersionAuto) orderedVersions = orderedVersions.slice(0, 1);
  const requestedLimit = options.recentVersions ?? options.maxVersions ?? RELEASE_NOTES_MAX_AUTO_VERSIONS;
  const maxVersions = Math.max(1, requestedLimit);
  const selected = orderedVersions.slice(0, maxVersions);

  const chunks: string[] = [];
  const renderedVersions: string[] = [];
  for (const version of selected) {
    const candidates = parts.filter((part) => part.version === version);
    const preferred = candidates.find((part) => (part.language === 'zh') === preferZh)
      ?? candidates.find((part) => part.language === 'en')
      ?? candidates[0];
    if (!preferred) continue;
    const body = localizePartMarkdown(preferred, options.displayLanguage);
    if (!body.trim()) continue;
    renderedVersions.push(version);
    chunks.push(`## ${version}\n\n${body}`);
  }

  return {
    found: chunks.length > 0,
    versions: renderedVersions,
    markdown: chunks.join('\n\n'),
    truncated: fromVersion !== null && orderedVersions.length > selected.length,
  };
}

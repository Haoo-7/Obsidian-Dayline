import type { MoodRecord } from './types';
import { formatDateParts } from './date-utils';
import { parseMoodScore } from './mood';

export interface MoodReportEntry {
  date: string;
  path?: string;
  mood?: MoodRecord;
  record?: MoodRecord;
}

export type MoodReportPeriod = 'week' | 'month' | 'year';

export interface MoodPeriodReport {
  key: string;
  startDate: string;
  endDate: string;
  recordCount: number;
  averageScore: number | null;
  minScore: number | null;
  maxScore: number | null;
  scoreCounts: Record<'-2' | '-1' | '0' | '1' | '2', number>;
  labelCounts: Record<string, number>;
}

export interface MoodLabelTrendPoint {
  key: string;
  count: number;
  averageScore: number | null;
}

export interface MoodLabelTrendSummary {
  label: string;
  count: number;
  averageScore: number | null;
  trend: MoodLabelTrendPoint[];
}

export interface MoodReports {
  weekly: MoodPeriodReport[];
  monthly: MoodPeriodReport[];
  yearly: MoodPeriodReport[];
  labelTrends: MoodLabelTrendSummary[];
}

export interface MoodReportOptions {
  from?: string;
  to?: string;
  includeEmpty?: boolean;
  /** First day of the reporting week: 0 Sunday or 1 Monday. */
  weekStartsOn?: 0 | 1;
}

function dateValue(date: string): Date {
  return new Date(`${date}T12:00:00Z`);
}

function dateString(date: Date): string {
  return formatDateParts(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function shiftDays(date: string, days: number): string {
  const value = dateValue(date);
  value.setUTCDate(value.getUTCDate() + days);
  return dateString(value);
}

function startOfWeek(date: string, weekStartsOn: 0 | 1 = 1): string {
  const value = dateValue(date);
  const day = value.getUTCDay();
  value.setUTCDate(value.getUTCDate() - ((day - weekStartsOn + 7) % 7));
  return dateString(value);
}

function periodInfo(date: string, period: MoodReportPeriod, weekStartsOn: 0 | 1 = 1): { key: string; startDate: string; endDate: string } {
  if (period === 'year') {
    const key = date.slice(0, 4);
    return { key, startDate: `${key}-01-01`, endDate: `${key}-12-31` };
  }
  if (period === 'month') {
    const key = date.slice(0, 7);
    const value = dateValue(`${key}-01`);
    value.setUTCMonth(value.getUTCMonth() + 1, 0);
    return { key, startDate: `${key}-01`, endDate: dateString(value) };
  }
  const startDate = startOfWeek(date, weekStartsOn);
  return { key: startDate, startDate, endDate: shiftDays(startDate, 6) };
}

function emptyScoreCounts(): Record<'-2' | '-1' | '0' | '1' | '2', number> {
  return { '-2': 0, '-1': 0, '0': 0, '1': 0, '2': 0 };
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;

/** Extract the calendar date carried by a note path such as `Daily/2026-04-01.md`. */
function dateFromNotePath(path: unknown): string | undefined {
  if (typeof path !== 'string') return undefined;
  for (const part of path.split(/[\\/]/u)) {
    const candidate = part.slice(0, 10);
    if (DATE_PATTERN.test(candidate)) return candidate;
  }
  const match = /(\d{4}-\d{2}-\d{2})/u.exec(path);
  return match?.[1];
}

/** Local calendar date of a timestamp, which keeps an evening entry in its own month. */
function localDateFromTimestamp(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return undefined;
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
}

/** Resolve an entry date from the note date, never from the UTC form of `recordedAt`. */
function entryDate(record: { date?: unknown; recordedAt?: unknown }, path?: unknown): string {
  const explicit = record.date;
  if (typeof explicit === 'string' && DATE_PATTERN.test(explicit.slice(0, 10))) return explicit.slice(0, 10);
  const fromPath = dateFromNotePath(path);
  if (fromPath) return fromPath;
  return localDateFromTimestamp(record.recordedAt) ?? '';
}

/**
 * `buildMoodReports` normalizes the same input four times — once per period
 * report plus the label trends — and each pass re-spreads every entry.
 *
 * The marker is set only on arrays this function built, never on caller input,
 * so a caller that mutates its own array between calls still gets a fresh
 * normalization. The marked array never escapes: the report builders sort it in
 * place and return reports, not the array.
 */
const NORMALIZED_ENTRIES = new WeakSet<MoodReportEntry[]>();

function normalizeEntries(input: MoodReportEntry[] | Record<string, MoodRecord> | MoodRecord[]): MoodReportEntry[] {
  if (Array.isArray(input)) {
    // Only arrays this function produced are in the set, so the cast is safe.
    if (NORMALIZED_ENTRIES.has(input as MoodReportEntry[])) return input as MoodReportEntry[];
    const normalized = input.map((value, index) => {
      if ('date' in (value as object)) {
        const item = value as MoodReportEntry;
        return { ...item, mood: item.mood || item.record };
      }
      const record = value as MoodRecord;
      const path = typeof record.path === 'string' ? record.path : String(index);
      return { date: entryDate(record, path), path, mood: record };
    }).filter((item) => DATE_PATTERN.test(item.date) && Boolean(item.mood));
    NORMALIZED_ENTRIES.add(normalized);
    return normalized;
  }
  return Object.entries(input || {}).map(([path, mood]) => ({
    path,
    date: entryDate(mood, path),
    mood,
  })).filter((item) => DATE_PATTERN.test(item.date));
}

function makeReport(info: { key: string; startDate: string; endDate: string }, entries: MoodReportEntry[]): MoodPeriodReport {
  const scoreCounts = emptyScoreCounts();
  const labelCounts = new Map<string, number>();
  let total = 0;
  let validCount = 0;
  let minScore: number | null = null;
  let maxScore: number | null = null;
  for (const entry of entries) {
    const score = parseMoodScore(entry.mood?.score);
    if (score === undefined) continue;
    validCount++;
    scoreCounts[String(score) as keyof typeof scoreCounts]++;
    total += score;
    minScore = minScore === null ? score : Math.min(minScore, score);
    maxScore = maxScore === null ? score : Math.max(maxScore, score);
    for (const label of entry.mood?.labels || []) labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
  }
  return {
    ...info,
    recordCount: validCount,
    averageScore: validCount ? Math.round((total / validCount) * 100) / 100 : null,
    minScore,
    maxScore,
    scoreCounts,
    labelCounts: Object.fromEntries(Array.from(labelCounts.entries()).sort(([a], [b]) => a.localeCompare(b))),
  };
}

function expandPeriodKeys(from: string, to: string, period: MoodReportPeriod, weekStartsOn: 0 | 1): Array<{ key: string; startDate: string; endDate: string }> {
  const result: Array<{ key: string; startDate: string; endDate: string }> = [];
  let cursor = period === 'week' ? startOfWeek(from, weekStartsOn) : period === 'month' ? `${from.slice(0, 7)}-01` : `${from.slice(0, 4)}-01-01`;
  const end = period === 'week' ? startOfWeek(to, weekStartsOn) : period === 'month' ? `${to.slice(0, 7)}-01` : `${to.slice(0, 4)}-01-01`;
  while (cursor <= end) {
    result.push(periodInfo(cursor, period, weekStartsOn));
    // Advancing past December 9999 would make a five-digit year sort before
    // the end key and restart the loop with a truncated year.
    if (cursor === end) break;
    if (period === 'week') cursor = shiftDays(cursor, 7);
    else if (period === 'month') cursor = dateString(new Date(Date.UTC(Number(cursor.slice(0, 4)), Number(cursor.slice(5, 7)), 1)));
    else cursor = formatDateParts(Number(cursor.slice(0, 4)) + 1, 1, 1);
  }
  return result;
}

export function buildMoodPeriodReport(input: MoodReportEntry[] | Record<string, MoodRecord> | MoodRecord[], period: MoodReportPeriod, options: MoodReportOptions = {}): MoodPeriodReport[] {
  const entries = normalizeEntries(input).sort((a, b) => a.date.localeCompare(b.date) || String(a.path || '').localeCompare(String(b.path || '')));
  const grouped = new Map<string, MoodReportEntry[]>();
  for (const entry of entries) {
    if (options.from && entry.date < options.from) continue;
    if (options.to && entry.date > options.to) continue;
    const info = periodInfo(entry.date, period, options.weekStartsOn ?? 1);
    const list = grouped.get(info.key) || [];
    list.push(entry);
    grouped.set(info.key, list);
  }
  let infos = Array.from(grouped.keys()).sort((a, b) => a.localeCompare(b)).map((key) => periodInfo(key.length === 4 ? `${key}-01-01` : key.length === 7 ? `${key}-01` : key, period, options.weekStartsOn ?? 1));
  if (options.includeEmpty && options.from && options.to) infos = expandPeriodKeys(options.from, options.to, period, options.weekStartsOn ?? 1);
  return infos.map((info) => makeReport(info, grouped.get(info.key) || []));
}

export function summarizeMoodLabelTrends(input: MoodReportEntry[] | Record<string, MoodRecord> | MoodRecord[], period: MoodReportPeriod = 'month', options: MoodReportOptions = {}): MoodLabelTrendSummary[] {
  const entries = normalizeEntries(input);
  const totals = new Map<string, { count: number; score: number; trend: Map<string, { count: number; score: number }> }>();
  for (const entry of entries) {
    if (options.from && entry.date < options.from) continue;
    if (options.to && entry.date > options.to) continue;
    const mood = entry.mood;
    if (!mood) continue;
    const score = parseMoodScore(mood.score);
    if (score === undefined) continue;
    const key = periodInfo(entry.date, period, options.weekStartsOn ?? 1).key;
    for (const label of mood.labels) {
      const current = totals.get(label) || { count: 0, score: 0, trend: new Map() };
      current.count++;
      current.score += score;
      const point = current.trend.get(key) || { count: 0, score: 0 };
      point.count++;
      point.score += score;
      current.trend.set(key, point);
      totals.set(label, current);
    }
  }
  return Array.from(totals.keys()).sort((a, b) => a.localeCompare(b)).map((label) => {
    const total = totals.get(label)!;
    const trend = Array.from(total.trend.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([key, point]) => ({
      key,
      count: point.count,
      averageScore: Math.round((point.score / point.count) * 100) / 100,
    }));
    return { label, count: total.count, averageScore: Math.round((total.score / total.count) * 100) / 100, trend };
  });
}

export function buildMoodReports(input: MoodReportEntry[] | Record<string, MoodRecord> | MoodRecord[], options: MoodReportOptions = {}): MoodReports {
  // Normalize once; the sub-builders recognize the result and skip their own
  // pass instead of re-spreading every entry four times.
  const entries = normalizeEntries(input);
  return {
    weekly: buildMoodPeriodReport(entries, 'week', options),
    monthly: buildMoodPeriodReport(entries, 'month', options),
    yearly: buildMoodPeriodReport(entries, 'year', options),
    labelTrends: summarizeMoodLabelTrends(entries, 'month', options),
  };
}

// Friendly aliases for callers that prefer report-oriented names.
export const generateMoodReports = buildMoodReports;
export const buildLabelTrends = summarizeMoodLabelTrends;

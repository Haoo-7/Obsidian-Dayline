import type { JournalEntry } from './types';
import { buildMoodReports, type MoodLabelTrendSummary, type MoodPeriodReport } from './mood-reports';
import { resolveWeekStart } from './i18n';
import { getTodayDate } from './date-utils';

export interface JournalStats {
  currentStreak: number;
  longestStreak: number;
  monthCompletionRate: number;
  /** Dates written so far this month, up to and including today. */
  monthRecordedDays: number;
  moodDistribution: Record<string, number>;
  labelCounts: Record<string, number>;
  trend: Array<{ date: string; score?: number }>;
  monthly: JournalPeriodStat[];
  quarterly: JournalPeriodStat[];
  yearly: JournalPeriodStat[];
  /** Per-label counts and average score by month. */
  labelTrends: MoodLabelTrendSummary[];
  weeklyMood: MoodPeriodReport[];
  monthlyMood: MoodPeriodReport[];
  yearlyMood: MoodPeriodReport[];
}

export interface JournalPeriodStat {
  key: string;
  entries: number;
  recordedDays: number;
  favoriteCount: number;
  moodAverage?: number;
}

export interface JournalMoodTrendPoint {
  date: string;
  score?: number;
}

/** Settings that shape date bucketing, matching the plugin's settings object. */
export interface JournalStatsSettings {
  weekStart?: string;
  /** IANA timezone from the weather settings; `auto` follows the host clock. */
  weatherTimezone?: string;
}

function dateOnly(value: Date): string {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
}

function shiftDate(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00`);
  value.setDate(value.getDate() + days);
  return dateOnly(value);
}

/**
 * Days since the epoch for an ISO date, using `Date.UTC` directly.
 *
 * The streak walks call this once per indexed date, and building a `Date` from a
 * string plus a `setDate` plus a reformat is the expensive way to answer "is
 * this the day after that one". Day numbers make the comparison arithmetic.
 */
function dayNumber(date: string): number {
  return Math.round(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)))
    / 86400000);
}

function uniqueDates(entries: JournalEntry[]): string[] {
  return Array.from(new Set(entries.map((entry) => entry.date))).sort();
}

function periodKey(date: string, period: 'month' | 'quarter' | 'year'): string {
  const year = date.slice(0, 4);
  if (period === 'year') return year;
  const month = Number(date.slice(5, 7));
  if (period === 'month') return `${year}-${String(month).padStart(2, '0')}`;
  return `${year}-Q${Math.floor((month - 1) / 3) + 1}`;
}

/** Build one mood slot for each natural day in the recent seven-day window. */
export function buildRecentMoodTrend(
  entries: JournalEntry[],
  today = new Date(),
  days = 7,
  timezone = 'auto',
): JournalMoodTrendPoint[] {
  const count = Math.max(0, Math.floor(days));
  const start = shiftDate(getTodayDate(timezone, today), -(count - 1));
  const dates = Array.from({ length: count }, (_, index) => shiftDate(start, index));
  // Only dates in the requested window can contribute. Keep the last entry
  // in the old stable (updatedAt, path) order, including exact ties.
  const selected = new Map<string, JournalEntry | undefined>(dates.map(date => [date, undefined]));
  for (const entry of entries) {
    if (!selected.has(entry.date) || !entry.mood) continue;
    const previous = selected.get(entry.date);
    if (!previous || (String(entry.mood.updatedAt || '').localeCompare(String(previous.mood?.updatedAt || ''))
      || entry.path.localeCompare(previous.path)) >= 0) selected.set(entry.date, entry);
  }
  return dates.map(date => ({ date, score: selected.get(date)?.mood?.score }));
}

/** Aggregate entries into deterministic month, quarter, and year buckets. */
export function aggregateJournalPeriods(entries: JournalEntry[], period: 'month' | 'quarter' | 'year'): JournalPeriodStat[] {
  const buckets = new Map<string, { entries: number; dates: Set<string>; favoriteCount: number; moodTotal: number; moodCount: number }>();
  for (const entry of entries) {
    const key = periodKey(entry.date, period);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { entries: 0, dates: new Set<string>(), favoriteCount: 0, moodTotal: 0, moodCount: 0 };
      buckets.set(key, bucket);
    }
    bucket.entries++;
    bucket.dates.add(entry.date);
    if (entry.favorite) bucket.favoriteCount++;
    if (entry.mood) {
      bucket.moodTotal += entry.mood.score;
      bucket.moodCount++;
    }
  }
  return Array.from(buckets.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([key, bucket]) => ({
    key,
    entries: bucket.entries,
    recordedDays: bucket.dates.size,
    favoriteCount: bucket.favoriteCount,
    moodAverage: bucket.moodCount > 0 ? Math.round((bucket.moodTotal / bucket.moodCount) * 100) / 100 : undefined,
  }));
}

/**
 * The streak and month figures the timeline's summary line actually shows.
 *
 * `calculateJournalStats` also builds three period aggregations, four mood
 * reports and a label trend, none of which the collapsed summary displays, so
 * the timeline uses this instead of paying for the whole report on every save.
 */
export function calculateJournalStreakSummary(
  entries: JournalEntry[],
  today = new Date(),
  settings: JournalStatsSettings = {},
): Pick<JournalStats, 'currentStreak' | 'longestStreak' | 'monthRecordedDays' | 'monthCompletionRate'> {
  // "Today" must come from the configured timezone, not the host clock, so the
  // streak and month figures agree with the dates the calendar and weather use.
  const todayString = getTodayDate(settings.weatherTimezone || 'auto', today);
  const dates = uniqueDates(entries);
  const yesterday = shiftDate(todayString, -1);
  const monthPrefix = todayString.slice(0, 7);
  let recordedThisMonth = 0;
  let currentStreak = 0;
  let longestStreak = 0;
  let run = 0;
  let previousDay: number | undefined;
  for (const date of dates) {
    const day = dayNumber(date);
    run = previousDay !== undefined && day - previousDay === 1 ? run + 1 : 1;
    longestStreak = Math.max(longestStreak, run);
    previousDay = day;
    // Ascending unique dates let today's run supersede yesterday's. Future
    // notes count towards the longest streak but cannot extend the current one.
    if (date === yesterday || date === todayString) currentStreak = run;
    if (date.startsWith(monthPrefix) && date <= todayString) recordedThisMonth++;
  }
  // Divide by the days elapsed so far, not the whole month: writing on the 1st,
  // 2nd, and 3rd is a complete month-to-date record, not 10%.
  const elapsedDaysThisMonth = Number(todayString.slice(8, 10)) || 1;
  return {
    currentStreak,
    longestStreak,
    monthRecordedDays: recordedThisMonth,
    monthCompletionRate: Math.round((recordedThisMonth / elapsedDaysThisMonth) * 100),
  };
}

export function calculateJournalStats(
  entries: JournalEntry[],
  today = new Date(),
  settings: JournalStatsSettings = {},
): JournalStats {
  const summary = calculateJournalStreakSummary(entries, today, settings);
  const { currentStreak, longestStreak, monthRecordedDays: recordedThisMonth, monthCompletionRate } = summary;
  const moodDistribution: Record<string, number> = {};
  const labelCounts: Record<string, number> = {};
  for (const entry of entries) {
    if (entry.mood) {
      const key = String(entry.mood.score);
      moodDistribution[key] = (moodDistribution[key] ?? 0) + 1;
      for (const label of entry.mood.labels) labelCounts[label] = (labelCounts[label] ?? 0) + 1;
    }
  }
  const moodInputs = entries.map((entry) => ({ date: entry.date, path: entry.path, mood: entry.mood }));
  const moodReports = buildMoodReports(moodInputs, { weekStartsOn: resolveWeekStart(settings) });
  return {
    currentStreak,
    longestStreak,
    monthCompletionRate,
    monthRecordedDays: recordedThisMonth,
    moodDistribution,
    labelCounts,
    trend: entries
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-14)
      .map((entry) => ({ date: entry.date, score: entry.mood?.score })),
    monthly: aggregateJournalPeriods(entries, 'month'),
    quarterly: aggregateJournalPeriods(entries, 'quarter'),
    yearly: aggregateJournalPeriods(entries, 'year'),
    labelTrends: moodReports.labelTrends,
    weeklyMood: moodReports.weekly,
    monthlyMood: moodReports.monthly,
    yearlyMood: moodReports.yearly,
  };
}

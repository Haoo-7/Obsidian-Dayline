import { formatDateParts, getTodayDate } from './date-utils';
import { resolveWeekStart } from './i18n';
import { calculateJournalStats, type JournalPeriodStat, type JournalStats, type JournalStatsSettings } from './journal-stats';
import { buildMoodPeriodReport, type MoodLabelTrendSummary, type MoodPeriodReport, type MoodReportEntry, type MoodReportPeriod } from './mood-reports';
import type { JournalEntry } from './types';

export interface JournalInsights {
  year: number;
  years: number[];
  days: Array<{ date: string; entry?: JournalEntry }>;
  stats: JournalStats;
  summary: JournalPeriodStat;
  labels: MoodLabelTrendSummary[];
  periods: Record<MoodReportPeriod, MoodPeriodReport[]>;
}

// Keep the title and link on the same note as the latest mood, matching
// the timeline's seven-day trend even when the index order changes.
function compareDayEntries(entry: JournalEntry, previous: JournalEntry): number {
  return Number(Boolean(entry.mood)) - Number(Boolean(previous.mood))
    || (entry.mood?.updatedAt || '').localeCompare(previous.mood?.updatedAt || '')
    || entry.path.localeCompare(previous.path);
}

export function projectDays(entries: JournalEntry[], year: number): JournalInsights['days'] {
  const byDate = new Map<string, JournalEntry>();
  for (const entry of entries) {
    const previous = byDate.get(entry.date);
    if (!previous || compareDayEntries(entry, previous) >= 0) byDate.set(entry.date, entry);
  }
  const days: JournalInsights['days'] = [];
  for (let month = 1; month <= 12; month++) {
    const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
    for (let day = 1; day <= length; day++) {
      const date = formatDateParts(year, month, day);
      days.push({ date, entry: byDate.get(date) });
    }
  }
  return days;
}

/** Place the existing reports on a calendar axis without averaging the entries again. */
function fillGaps(
  reports: MoodPeriodReport[],
  period: MoodReportPeriod,
  firstYear: number,
  lastYear: number,
  weekStartsOn: 0 | 1,
): MoodPeriodReport[] {
  const byKey = new Map(reports.map(report => [report.key, report]));
  const slots = buildMoodPeriodReport([], period, {
    from: formatDateParts(firstYear, 1, 1),
    to: formatDateParts(lastYear, 12, 31),
    includeEmpty: true,
    weekStartsOn,
  });
  return slots.map(slot => byKey.get(slot.key) ?? slot);
}

// Compute the archive on demand from exactly the entries visible to this view.
export function buildYearArchive(entries: JournalEntry[], years: number[]): { months: Map<number, number[]>; peak: number } {
  const months = new Map(years.map(year => [year, Array<number>(12).fill(0)]));
  let peak = 0;
  for (const entry of entries) {
    const counts = months.get(Number(entry.date.slice(0, 4)));
    if (!counts) continue;
    const month = Number(entry.date.slice(5, 7)) - 1;
    counts[month]++;
    peak = Math.max(peak, counts[month]);
  }
  return { months, peak };
}

/** The timeline supplies its filtered entries. Only the yearly trend spans years. */
export function buildJournalInsights(
  entries: JournalEntry[],
  selectedYear?: number,
  today = new Date(),
  settings: JournalStatsSettings = {},
): JournalInsights {
  const currentYear = Number(getTodayDate(settings.weatherTimezone, today).slice(0, 4));
  const available = new Set([currentYear]);
  for (const entry of entries) available.add(Number(entry.date.slice(0, 4)));
  const years = [...available].sort((a, b) => b - a);
  const year = selectedYear !== undefined && available.has(selectedYear) ? selectedYear : currentYear;
  const key = String(year).padStart(4, '0');
  const selected: JournalEntry[] = [];
  const otherMoods: MoodReportEntry[] = [];
  for (const entry of entries) {
    if (entry.date.slice(0, 4) === key) selected.push(entry);
    else if (entry.mood) otherMoods.push({ date: entry.date, path: entry.path, mood: entry.mood });
  }
  const stats = calculateJournalStats(selected, today, settings);
  const yearly = [...stats.yearlyMood, ...buildMoodPeriodReport(otherMoods, 'year')];
  const weekStart = resolveWeekStart(settings);
  return {
    year,
    years,
    days: projectDays(selected, year),
    stats,
    summary: stats.yearly[0] ?? { key, recordedDays: 0, entries: 0, favoriteCount: 0 },
    labels: [...stats.labelTrends].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    periods: {
      week: fillGaps(stats.weeklyMood, 'week', year, year, weekStart),
      month: fillGaps(stats.monthlyMood, 'month', year, year, weekStart),
      year: fillGaps(yearly, 'year', years[years.length - 1], years[0], weekStart),
    },
  };
}

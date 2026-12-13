import { describe, expect, it } from 'vitest';
import { aggregateJournalPeriods, buildRecentMoodTrend, calculateJournalStats, calculateJournalStreakSummary } from '../src/journal-stats';
import type { JournalEntry } from '../src/types';

function entry(date: string, score?: -2 | -1 | 0 | 1 | 2): JournalEntry {
  return {
    path: `${date}.md`, date, title: date, excerpt: '', sourceId: 'daily', sourcePath: 'Calendar/Daily',
    sourceType: 'daily', favorite: false, attachments: [],
    mood: score === undefined ? undefined : { score, labels: ['calm'], recordedAt: date, updatedAt: date },
    frontmatter: {},
  };
}

describe('journal stats', () => {
  it('stops the current streak at today or yesterday while retaining longer future runs', () => {
    const now = new Date('2024-03-01T12:00:00Z');
    const entries = ['2024-03-03', '2024-02-29', '2024-03-02', '2024-02-28', '2024-02-29', '2024-03-04']
      .map(date => entry(date));
    const summary = () => calculateJournalStreakSummary(entries, now, { weatherTimezone: 'UTC' });
    expect(summary()).toMatchObject({ currentStreak: 2, longestStreak: 3, monthRecordedDays: 0 });
    entries.push(entry('2024-03-01'));
    expect(summary()).toMatchObject({ currentStreak: 3, longestStreak: 6, monthRecordedDays: 1 });
  });

  it('selects the latest mood by timestamp, then path, then stable input order', () => {
    const date = '2026-01-01';
    const items = [entry(date, 1), entry(date, 0), entry(date, 2), entry(date, -1)];
    items[0].path = items[2].path = 'b.md';
    items[1].path = 'a.md';
    items[3].path = 'c.md';
    items[3].mood!.updatedAt = '2025-12-31';
    expect(buildRecentMoodTrend(items, new Date(2026, 0, 1, 12), 1)).toEqual([{ date, score: 2 }]);
  });

  it('calculates current and longest streaks and mood distribution', () => {
    const stats = calculateJournalStats([
      entry('2026-07-15', 1), entry('2026-07-16', 2), entry('2026-07-18', -1),
    ], new Date(2026, 6, 18, 12));
    expect(stats.currentStreak).toBe(1);
    expect(stats.longestStreak).toBe(2);
    expect(stats.moodDistribution).toEqual({ '1': 1, '2': 1, '-1': 1 });
    expect(stats.labelCounts.calm).toBe(3);
    expect(stats.monthly[0]).toMatchObject({ key: '2026-07', entries: 3, recordedDays: 3 });
    expect(stats.quarterly[0]).toMatchObject({ key: '2026-Q3', entries: 3 });
    expect(stats.yearly[0]).toMatchObject({ key: '2026', entries: 3 });
  });

  it('aggregates duplicate entries by unique recorded day and mood average', () => {
    expect(aggregateJournalPeriods([entry('2026-01-01', 2), entry('2026-01-01', 0)], 'quarter')).toEqual([
      { key: '2026-Q1', entries: 2, recordedDays: 1, favoriteCount: 0, moodAverage: 1 },
    ]);
  });

  it('passes the resolved week start into mood reports', () => {
    const stats = calculateJournalStats([
      entry('2026-01-04', 1),
      entry('2026-01-05', 2),
    ], new Date(2026, 0, 5, 12), { weekStart: 'sunday' });
    expect(stats.weeklyMood.map((item) => item.key)).toEqual(['2026-01-04']);
  });

  it('keeps missing calendar days as empty slots in the seven-day mood trend', () => {
    expect(buildRecentMoodTrend([
      entry('2026-08-05', 1),
      entry('2026-08-08', -1),
    ], new Date(2026, 7, 11, 12))).toEqual([
      { date: '2026-08-05', score: 1 },
      { date: '2026-08-06', score: undefined },
      { date: '2026-08-07', score: undefined },
      { date: '2026-08-08', score: -1 },
      { date: '2026-08-09', score: undefined },
      { date: '2026-08-10', score: undefined },
      { date: '2026-08-11', score: undefined },
    ]);
  });

  it('rates the month against the days elapsed so far, not the whole month', () => {
    const stats = calculateJournalStats([
      entry('2026-05-01'), entry('2026-05-02'), entry('2026-05-03'),
    ], new Date(2026, 4, 3, 12));
    expect(stats.monthCompletionRate).toBe(100);
  });

  it('derives today from the configured weather timezone', () => {
    const entries = [entry('2026-05-01'), entry('2026-05-02'), entry('2026-05-03')];
    // 2026-05-03T12:00Z is 2026-05-04 in UTC+14 and still 2026-05-03 in UTC-11.
    const now = new Date('2026-05-03T12:00:00Z');
    expect(calculateJournalStats(entries, now, { weatherTimezone: 'Pacific/Kiritimati' }).monthCompletionRate).toBe(75);
    expect(calculateJournalStats(entries, now, { weatherTimezone: 'Pacific/Midway' }).monthCompletionRate).toBe(100);
  });

  it('anchors the recent mood trend to the configured weather timezone', () => {
    const now = new Date('2026-05-03T12:00:00Z');
    const lastDate = (timezone: string) => buildRecentMoodTrend([], now, 7, timezone).at(-1)?.date;
    expect(lastDate('Pacific/Kiritimati')).toBe('2026-05-04');
    expect(lastDate('Pacific/Midway')).toBe('2026-05-03');
  });
});

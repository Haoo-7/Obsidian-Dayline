import { describe, expect, it } from 'vitest';
import { buildJournalInsights } from '../src/journal-insights';
import { filterJournalEntries } from '../src/journal-timeline-filters';
import type { JournalEntry, MoodRecord } from '../src/types';

const today = new Date('2026-01-02T12:00:00Z');
const settings = { weatherTimezone: 'UTC', weekStart: 'monday' };

function note(date: string, score?: MoodRecord['score'], labels: string[] = []): JournalEntry {
  return {
    path: date + '.md', date, title: date, excerpt: '', sourceId: 'daily', sourcePath: 'Daily',
    sourceType: 'daily', favorite: false, attachments: [], frontmatter: {},
    mood: score === undefined ? undefined : { score, labels, recordedAt: date, updatedAt: date },
  };
}

describe('journal insights', () => {
  it('counts unique days separately from entries, favorites and scores in the selected year', () => {
    const written = note('2026-01-02');
    const neutral = { ...note('2026-01-01', 0), path: 'a.md', favorite: true };
    const entries = [note('2025-12-31', -2), note('2026-01-01'), written, neutral];
    const insights = buildJournalInsights(entries, undefined, today, settings);
    expect(insights.years).toEqual([2026, 2025]);
    expect(insights.summary).toEqual({ key: '2026', recordedDays: 2, entries: 3, favoriteCount: 1, moodAverage: 0 });
    expect(insights.stats).toMatchObject({ currentStreak: 2, longestStreak: 2, moodDistribution: { '0': 1 } });
    expect(insights.days).toHaveLength(365);
    expect(insights.days.slice(0, 3).map(day => day.entry)).toEqual([neutral, written, undefined]);
    expect(insights.days.at(-1)?.date).toBe('2026-12-31');
  });

  it('defaults to the configured local year and projects leap day without skipping or spilling dates', () => {
    const leap = note('2024-02-29', 1);
    const entries = [leap, note('2024-03-01'), note('2023-12-31')];
    const now = new Date('2024-12-31T12:00:00Z');
    const east = buildJournalInsights(entries, undefined, now, { weatherTimezone: 'Pacific/Kiritimati' });
    expect(east.year).toBe(2025);
    expect(east.years).toEqual([2025, 2024, 2023]);
    const west = buildJournalInsights(entries, undefined, now, { weatherTimezone: 'Pacific/Midway' });
    expect(west.year).toBe(2024);
    expect(west.days).toHaveLength(366);
    expect(west.days[59]).toEqual({ date: leap.date, entry: leap });
    expect(west.days[60].date).toBe('2024-03-01');
    expect(west.days.at(-1)?.date).toBe('2024-12-31');
    expect(west.periods.month[1].endDate).toBe('2024-02-29');
  });

  it('stops at the final four-digit calendar year and preserves leading zeros in period keys', () => {
    const last = buildJournalInsights([note('9999-12-31', 1)], 9999, new Date('9999-12-31T12:00:00Z'), settings);
    expect(last.periods.year.map(report => report.key)).toEqual(['9999']);
    expect(last.periods.month).toHaveLength(12);
    expect(last.periods.month.at(-1)).toMatchObject({ key: '9999-12', recordCount: 1 });
    const early = buildJournalInsights([note('0998-12-31', 1)], 998, new Date('1000-01-01T12:00:00Z'), settings);
    expect(early.periods.year.map(report => report.key)).toEqual(['0998', '0999', '1000']);
    expect(early.periods.month[11]).toMatchObject({ key: '0998-12', endDate: '0998-12-31' });
  });

  it('links each pixel to the latest scored note, breaking timestamp ties by path', () => {
    const date = '2026-01-01';
    const early = { ...note(date, -2), path: 'z.md' };
    const later = { ...note(date, 1), path: 'a.md' };
    later.mood!.updatedAt = date + 'T20:00:00Z';
    const latest = { ...later, path: 'b.md', title: 'After dinner' };
    const entries = [later, latest, early, note(date)];
    for (const order of [entries, [...entries].reverse()]) {
      const { days, summary } = buildJournalInsights(order, undefined, today, settings);
      expect(days[0].entry).toBe(latest);
      expect(summary).toMatchObject({ entries: 4, recordedDays: 1, moodAverage: 0 });
    }
  });

  it('keeps weeks inside the selected entries and exposes empty periods as gaps in every series', () => {
    const entries = [note('2024-12-31', -1), note('2026-01-01', 0), note('2026-03-01', 2), note('2027-01-01', -2)];
    const { periods, years } = buildJournalInsights(entries, 2026, today, settings);
    expect(years).toEqual([2027, 2026, 2024]);
    expect(periods.week[0]).toMatchObject({ key: '2025-12-29', averageScore: 0 });
    expect(periods.week[1]).toMatchObject({ recordCount: 0, averageScore: null });
    expect(periods.week.at(-1)).toMatchObject({ key: '2026-12-28', recordCount: 0 });
    expect(periods.month).toHaveLength(12);
    expect(periods.month[1]).toMatchObject({ key: '2026-02', recordCount: 0, averageScore: null });
    expect(periods.year.map(report => [report.key, report.recordCount, report.averageScore])).toEqual([
      ['2024', 1, -1], ['2025', 0, null], ['2026', 2, 1], ['2027', 1, -2],
    ]);
    const sunday = buildJournalInsights(entries, 2026, today, { ...settings, weekStart: 'sunday' });
    expect(sunday.periods.week[0].key).toBe('2025-12-28');
  });

  it('uses the same timeline scope for the year picker, writing totals, labels and multi-year trend', () => {
    const kept = { ...note('2024-05-01', 0, ['calm']), searchText: 'quiet walk', favorite: true };
    const entries = [
      kept, { ...note('2024-05-02', 2, ['joyful']), searchText: 'quiet walk' },
      { ...note('2025-03-05', 1, ['hopeful']), searchText: 'dinner', favorite: true },
    ];
    const filtered = filterJournalEntries(entries, { query: 'walk', favoriteOnly: true });
    const insights = buildJournalInsights(filtered, 2024, today, settings);
    expect(insights.years).toEqual([2026, 2024]);
    expect(insights.summary).toMatchObject({ entries: 1, favoriteCount: 1 });
    expect(insights.days.filter(day => day.entry)).toEqual([{ date: kept.date, entry: kept }]);
    expect(insights.labels.map(label => label.label)).toEqual(['calm']);
    expect(insights.periods.year.map(report => report.recordCount)).toEqual([1, 0, 0]);
    expect(buildJournalInsights(filtered, 2025, today, settings).year).toBe(2026);
  });

  it('ranks custom and built-in labels by frequency, then name, with the mean across all uses', () => {
    const entries = [
      note('2026-01-01', 1, ['focused', 'walk']), note('2026-02-12', -1, ['walk', 'tired']),
      note('2026-02-15', -2, ['walk']), note('2026-03-01', 0, ['focused', 'tired']),
      note('2025-01-01', 2, ['walk']),
    ];
    const { labels } = buildJournalInsights(entries, 2026, today, settings);
    expect(labels.map(item => [item.label, item.count, item.averageScore])).toEqual([
      ['walk', 3, -0.67], ['focused', 2, 0.5], ['tired', 2, -0.5],
    ]);
    expect(labels[0].trend).toEqual([
      { key: '2026-01', count: 1, averageScore: 1 },
      { key: '2026-02', count: 2, averageScore: -1.5 },
    ]);
  });

  it('keeps an empty vault navigable without implying neutral moods', () => {
    const insights = buildJournalInsights([], undefined, today, settings);
    expect(insights.years).toEqual([2026]);
    expect(insights.summary).toEqual({ key: '2026', entries: 0, recordedDays: 0, favoriteCount: 0 });
    expect(insights.days.every(day => !day.entry)).toBe(true);
    expect(insights.labels).toEqual([]);
    expect(insights.stats.moodDistribution).toEqual({});
    expect(Object.values(insights.periods).flat().every(report => report.averageScore === null)).toBe(true);
  });
});

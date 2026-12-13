/**
 * Benchmarks for the per-render helpers that sit behind the calendar grid and
 * the timeline cards.
 */
import { bench, describe } from 'vitest';
import { JournalIndex } from '../src/journal-index';
import { weatherConfigKey } from '../src/weather-cache';
import { formatJournalDate, getCalendarWeekdays, t } from '../src/i18n';
import { getTodayDate } from '../src/date-utils';
import { aggregateCalendarDays } from '../src/calendar-summary';
import { buildVault, makeBenchApp } from './vault';

const NOTES = Number(process.env.BENCH_NOTES || 2000);
const files = buildVault({ notes: NOTES });
const app = makeBenchApp(files);
const settings = { dailyFolder: 'Calendar/Daily', dailyNoteFormat: 'YYYY-MM-DD' };
const index = new JournalIndex(app);
await index.refresh(settings);
const entries = index.getEntries();

const weatherSettings = {
  weatherLatitude: '31.2304',
  weatherLongitude: '121.4737',
  weatherUnits: 'metric',
  weatherTimezone: 'auto',
};
const displaySettings = { displayLanguage: 'zh' };

describe('calendar month lookup', () => {
  bench('filter every entry for one month', () => {
    entries.filter((entry) => entry.date.startsWith('2026-12'));
  });
  bench('index.getEntriesInDateRange', () => {
    index.getEntriesInDateRange('2026-12-01', '2026-12-31');
  });
  bench('aggregate the month from the range', () => {
    aggregateCalendarDays(index.getEntriesInDateRange('2026-12-01', '2026-12-31'));
  });
});

describe('weather config key', () => {
  bench('weatherConfigKey x100', () => {
    for (let i = 0; i < 100; i++) weatherConfigKey(weatherSettings);
  });
});

describe('intl helpers', () => {
  bench('formatJournalDate x31 (one month of cells)', () => {
    for (let day = 1; day <= 31; day++) {
      formatJournalDate(`2026-12-${String(day).padStart(2, '0')}`, displaySettings);
    }
  });
  bench('getCalendarWeekdays x31', () => {
    for (let i = 0; i < 31; i++) getCalendarWeekdays(displaySettings);
  });
  bench('getTodayDate x100', () => {
    for (let i = 0; i < 100; i++) getTodayDate('auto');
  });
  bench('t() with a count x100', () => {
    // `calendarEntryCount` is the key that carries a `count` and therefore takes
    // the plural-selection branch; `entries` is a plain placeholder.
    for (let i = 0; i < 100; i++) t(displaySettings, 'calendarEntryCount', { count: i });
  });
});

describe('index access', () => {
  bench('getEntry by path x1000', () => {
    for (let i = 0; i < 1000; i++) index.getEntry(files[i % files.length].path);
  });
  bench('linear find by path x1000', () => {
    for (let i = 0; i < 1000; i++) entries.find((entry) => entry.path === files[i % files.length].path);
  });
});

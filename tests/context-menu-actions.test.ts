import { expect, it } from 'vitest';
import { buildCalendarCellMenuSpec, buildTimelineCardMenuSpec } from '../src/context-menu-actions';
import { aggregateCalendarDays } from '../src/calendar-summary';
import { mediaAttachmentsFromLinks } from '../src/media-links';
import type { JournalEntry } from '../src/types';

const date = '2026-07-01';
const note = (path: string, ...images: string[]) => ({ date, path, media: mediaAttachmentsFromLinks(images, path), favorite: true } as JournalEntry);

it('offers creation and mood on blank or weather-only days', () => {
  expect(buildCalendarCellMenuSpec(undefined, date)).toEqual([{ id: 'createNote' }, { id: 'mood' }]);
  expect(buildCalendarCellMenuSpec({ date, entries: [] } as unknown as import('../src/types').CalendarDaySummary, date)).toHaveLength(2);
});
it('only offers cover selection for multiple distinct images in the primary journal', () => {
  const first = note('a.md', 'a.jpg', '[[a.jpg|100]]', 'b.mov');
  const second = note('b.md', 'b.jpg', 'c.png');
  const day = aggregateCalendarDays([first, second]).get(date)!;
  expect(buildCalendarCellMenuSpec(day, date).map(a => a.id)).toEqual(['open', 'mood', 'toggleFavorite', 'viewInTimeline']);
  day.primaryEntryPath = second.path;
  expect(buildCalendarCellMenuSpec(day, date).map(a => a.id)).toEqual(['open', 'mood', 'toggleFavorite', 'chooseCover', 'viewInTimeline']);
  expect(buildTimelineCardMenuSpec(second).map(a => a.id)).toEqual(['open', 'editTitle', 'mood', 'toggleFavorite', 'chooseCover']);
  expect(buildTimelineCardMenuSpec(first)).toContainEqual({ id: 'toggleFavorite', favorite: true });
  expect(buildTimelineCardMenuSpec(note('blank.md')).map(a => a.id)).toEqual(['open', 'editTitle', 'mood', 'toggleFavorite']);
});

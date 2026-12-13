import { collectJournalPhotos } from './journal-gallery';
import type { CalendarDaySummary, JournalEntry } from './types';

export interface JournalMenuAction {
  id: 'open' | 'createNote' | 'mood' | 'editTitle' | 'toggleFavorite' | 'chooseCover' | 'viewInTimeline';
  favorite?: boolean;
}

function entryActions(entry: JournalEntry, editTitle: boolean): JournalMenuAction[] {
  const actions: JournalMenuAction[] = [{ id: 'open' }];
  if (editTitle) actions.push({ id: 'editTitle' });
  actions.push({ id: 'mood' }, { id: 'toggleFavorite', favorite: entry.favorite });
  if (collectJournalPhotos(entry).length >= 2) actions.push({ id: 'chooseCover' });
  return actions;
}

export function buildCalendarCellMenuSpec(summary: CalendarDaySummary | undefined, date: string): JournalMenuAction[] {
  const entry = summary?.date === date
    ? summary.entries.find((candidate) => candidate.path === summary.primaryEntryPath) ?? summary.entries[0]
    : undefined;
  return entry ? [...entryActions(entry, false), { id: 'viewInTimeline' }] : [{ id: 'createNote' }, { id: 'mood' }];
}

export function buildTimelineCardMenuSpec(entry: JournalEntry): JournalMenuAction[] {
  return entryActions(entry, true);
}

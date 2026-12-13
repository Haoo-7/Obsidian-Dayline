import { journalEntryMatchesMediaFilter } from './journal-timeline-filters';
import type { JournalEntry } from './types';

export function collectRandomMemoryCandidates(entries: readonly JournalEntry[], todayDate: string): JournalEntry[] {
  return entries.filter(entry => entry.date < todayDate && (entry.excerpt.trim() || journalEntryMatchesMediaFilter(entry, 'image')));
}

export class RandomMemoryDeck {
  private queue: JournalEntry[] = [];
  private previousPath?: string;

  constructor(private readonly entries: readonly JournalEntry[], private readonly random = Math.random) {}

  next(): JournalEntry | undefined {
    if (!this.queue.length) {
      this.queue = [...this.entries];
      for (let index = this.queue.length - 1; index > 0; index--) {
        const swap = Math.floor(this.random() * (index + 1));
        [this.queue[index], this.queue[swap]] = [this.queue[swap], this.queue[index]];
      }
      const last = this.queue.length - 1;
      if (last > 0 && this.queue[last].path === this.previousPath) {
        const swap = Math.floor(this.random() * last);
        [this.queue[last], this.queue[swap]] = [this.queue[swap], this.queue[last]];
      }
    }
    const entry = this.queue.pop();
    this.previousPath = entry?.path;
    return entry;
  }
}

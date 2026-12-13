import { journalEntryMatchesMediaFilter } from './journal-timeline-filters';
import type { JournalEntry } from './types';

function hasMemory(entry: JournalEntry): boolean {
  return journalEntryMatchesMediaFilter(entry, 'image') || Boolean(entry.excerpt.trim());
}

export function collectRandomMemoryCandidates(entries: readonly JournalEntry[], todayDate: string): JournalEntry[] {
  // Indexed excerpts are getters that scan the entire note. Defer those until
  // the card is drawn, while still rejecting already-known blanks up front.
  return entries.filter(entry => entry.date < todayDate
    && (typeof Object.getOwnPropertyDescriptor(entry, 'excerpt')?.get === 'function' || hasMemory(entry)));
}

export class RandomMemoryDeck {
  private queue: JournalEntry[] = [];
  private readonly eligible: JournalEntry[] = [];
  private firstRound = true;
  private previousPath?: string;

  constructor(entries: readonly JournalEntry[], private readonly random = Math.random) {
    this.shuffle(entries);
  }

  private shuffle(entries: readonly JournalEntry[]): void {
    this.queue = [...entries];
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

  next(): JournalEntry | undefined {
    while (this.firstRound && this.queue.length) {
      const entry = this.queue.pop()!;
      if (!hasMemory(entry)) continue;
      this.eligible.push(entry);
      this.previousPath = entry.path;
      return entry;
    }
    this.firstRound = false;
    if (!this.queue.length) this.shuffle(this.eligible);
    const entry = this.queue.pop();
    this.previousPath = entry?.path;
    return entry;
  }
}

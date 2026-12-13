import { describe, expect, it } from 'vitest';
import { collectRandomMemoryCandidates, RandomMemoryDeck } from '../src/random-memory';
import type { JournalEntry } from '../src/types';

const note = (date: string, excerpt = 'body', cover?: string) => ({ path: date + '.md', date, excerpt, cover } as JournalEntry);

describe('random memory', () => {
  it('skips today, future, and empty notes but keeps image-only memories', () => {
    const entries = [note('2026-04-05'), note('2026-04-04'), note('2026-04-03', ' '), note('2026-04-02', '', 'photo.png'), note('2026-04-01')];
    entries.push({ ...note('2026-03-31', ''), attachments: ['![[lake.jpg|200]]'] });
    expect(collectRandomMemoryCandidates(entries, '2026-04-04')).toEqual(entries.slice(3));
  });
  it('uses each entry once and prevents repeats at shuffle boundaries', () => {
    const entries = [note('2026-01-01'), note('2026-01-02'), note('2026-01-03')];
    const deck = new RandomMemoryDeck(entries, () => 0.99);
    const draws = Array.from({ length: 30 }, () => deck.next()!.path);
    for (let i = 0; i < draws.length; i += 3) expect(new Set(draws.slice(i, i + 3)).size).toBe(3);
    expect(draws.every((path, i) => path !== draws[i - 1])).toBe(true);
    expect(entries[0].date).toBe('2026-01-01');
  });
  it('swaps out a repeated first card when a shuffle reverses a two-card deck', () => {
    const entries = [note('2026-01-01'), note('2026-01-02')];
    const draws = [0.9, 0, 0];
    const deck = new RandomMemoryDeck(entries, () => draws.shift()!);
    expect([deck.next(), deck.next(), deck.next(), deck.next()]).toEqual([entries[1], entries[0], entries[1], entries[0]]);
  });
  it('handles empty and single-entry decks', () => {
    expect(new RandomMemoryDeck([]).next()).toBeUndefined();
    const single = new RandomMemoryDeck([note('2026-01-01')]);
    expect(single.next()).toBe(single.next());
  });
});

it('draws lazily from 10,000 cold excerpts and never reads an image to qualify it', () => {
  let reads = 0;
  const entries = Array.from({ length: 10000 }, (_, i) => Object.defineProperty(
    { ...note('2026-01-01'), path: i + '.md' }, 'excerpt', { get() { reads++; return 'body'; } }));
  entries[9999].attachments = ['lake.jpg'];
  const deck = new RandomMemoryDeck(collectRandomMemoryCandidates(entries, '2026-02-01'), () => 0.99999);
  const cold = reads;
  expect(deck.next()?.path).toBe('9999.md');
  const image = reads;
  expect(deck.next()?.path).toBe('9998.md');
  console.log({ cold, image, text: reads });
  expect([cold, image, reads]).toEqual([0, 0, 1]);
});

it('skips lazy blanks even at round boundaries and terminates on an all-blank vault', () => {
  const blank = Object.defineProperty(note('2026-01-01'), 'excerpt', { get: () => ' ' });
  const a = note('2026-01-02'), b = note('2026-01-03');
  const deck = new RandomMemoryDeck([a, b, blank], () => 0);
  const draws = Array.from({ length: 10 }, () => deck.next()?.path);
  expect(draws.every((path, i) => (path === a.path || path === b.path) && path !== draws[i - 1])).toBe(true);
  expect(new RandomMemoryDeck([blank]).next()).toBeUndefined();
});

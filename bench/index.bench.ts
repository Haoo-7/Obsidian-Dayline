/**
 * Dayline performance benchmarks.
 *
 * Run with:  npx vitest bench --config bench/vitest.config.ts
 *
 * Every benchmark runs against a synthetic vault of the same shape a real
 * Dayline user has, so the numbers describe the plugin's own hot paths rather
 * than Obsidian's. `NOTES` can be overridden to see how each path scales.
 */
import { bench, describe } from 'vitest';
import { JournalIndex } from '../src/journal-index';
import { aggregateCalendarDays } from '../src/calendar-summary';
import { extractExcerpt } from '../src/excerpt';
import { buildJournalSearchText, parseJournalTags } from '../src/journal-search';
import {
  buildJournalLocationOptions,
  buildJournalTagOptions,
  filterJournalEntries,
} from '../src/journal-timeline-filters';
import { createMediaAttachment, mediaAttachmentsFromLinks } from '../src/media-links';
import { matchesDatePrefixedImage } from '../src/date-utils';
import { buildVault, makeBenchApp } from './vault';

const NOTES = Number(process.env.BENCH_NOTES || 2000);
const files = buildVault({ notes: NOTES });
const app = makeBenchApp(files);
const settings = { dailyFolder: 'Calendar/Daily', dailyNoteFormat: 'YYYY-MM-DD' };

const index = new JournalIndex(app);
await index.refresh(settings);
const entries = index.getEntries();
let change = 0;

describe(`journal index (${NOTES} notes)`, () => {
  bench('full rebuild', async () => {
    const fresh = new JournalIndex(app);
    await fresh.refresh(settings);
  });

  bench('single file change -> resort + emit', async () => {
    await index.refreshFile(files[change++ % files.length].path, settings);
  });
});

describe('timeline filtering', () => {
  bench('filter: hot text query', () => {
    filterJournalEntries(entries, { query: 'morning walk' });
  });

  bench('filter: empty', () => {
    filterJournalEntries(entries);
  });

  bench('filter: tag', () => {
    filterJournalEntries(entries, { tag: 'travel' });
  });

  bench('filter: location', () => {
    filterJournalEntries(entries, { location: 'name:city' });
  });

  bench('filter: media kind', () => {
    filterJournalEntries(entries, { media: 'image' });
  });

  bench('filter: combined', () => {
    filterJournalEntries(entries, { query: 'rain', tag: 'home', media: 'image', favoriteOnly: false });
  });

  bench('build location options', () => {
    buildJournalLocationOptions(entries);
  });

  bench('build tag options', () => {
    buildJournalTagOptions(entries);
  });
});

describe('per-entry text work', () => {
  const bodies = files.slice(0, 200);

  bench('extractExcerpt x200', () => {
    for (const file of bodies) extractExcerpt(file.content);
  });

  bench('parseJournalTags x200', () => {
    for (const file of bodies) parseJournalTags(file.frontmatter, file.content, file.tags);
  });

  bench('buildJournalSearchText x200', () => {
    for (const file of bodies) {
      buildJournalSearchText({
        path: file.path,
        title: `Day ${file.basename}`,
        excerpt: 'excerpt',
        body: file.content,
        frontmatter: file.frontmatter,
        tags: ['journal', 'travel'],
      });
    }
  });
});

describe('media classification', () => {
  const links = files.flatMap((file) => file.embeds.map((embed) => embed.link));

  bench(`mediaAttachmentsFromLinks (${links.length} links)`, () => {
    mediaAttachmentsFromLinks(links, 'Calendar/Daily/2026-12-01.md');
  });

  bench('createMediaAttachment x1000', () => {
    for (let i = 0; i < 1000; i++) createMediaAttachment(links[i % links.length], 'x.md');
  });

  bench('matchesDatePrefixedImage x1000', () => {
    for (let i = 0; i < 1000; i++) matchesDatePrefixedImage(links[i % links.length], '2026-12-01');
  });
});

describe('calendar', () => {
  const monthEntries = entries.filter((entry) => entry.date.startsWith('2026-12'));

  bench('aggregateCalendarDays (one month)', () => {
    aggregateCalendarDays(monthEntries);
  });

  bench('aggregateCalendarDays (all entries)', () => {
    aggregateCalendarDays(entries);
  });
});

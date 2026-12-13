# Dayline performance benchmarks

Synthetic-vault benchmarks for the plugin's hot paths. They run the real source
modules, so they measure Dayline's own work rather than Obsidian's.

```bash
npx vitest bench --config bench/vitest.config.ts --run
```

`BENCH_NOTES` scales the vault (default 2000 journal notes, 4 embedded photos
each, ~2.3 KB bodies):

```bash
BENCH_NOTES=10000 npx vitest bench --config bench/vitest.config.ts --run
```

| File | Covers |
| --- | --- |
| `index.bench.ts` | journal index rebuild, single-file change, timeline filters, per-entry text work, media classification |
| `lifecycle.bench.ts` | paired cold and hot search, typing, separate JSDOM timeline, streak and trend |
| `render.bench.ts` | calendar month lookup, weather config key, Intl helpers, index path lookup |
| `guard-strategies.bench.ts` | individual costs of excerpt guard strategies |
| `vault.ts` | deterministic vault generator and the minimal Obsidian `app` the index consumes |

The bench config is separate from `vitest.config.ts` on purpose: `npm test` must
not pay for the synthetic vault, and benchmark timings must not mix into the
correctness suite.


## Reading the paired samples

Discard the first `paired ms` line (one runner warmup). Take the median and
range of the next seven lines for each column, in this order.

1. Construct and refresh a new index with in-memory reads.
2. Search for `morning walk` immediately, with no window or idle warmup.
3. Elapsed time from construction through the first search in that sample.
4. Repeat the same search immediately.
5. Run six successive prefix queries, ending with `morning 2026-12`.
6. Render the first 50 timeline cards synchronously in JSDOM on another
   freshly rebuilt index. This excludes the rebuild, image loading, browser
   layout, paint and host startup.
7. Calculate the streak summary and seven-day mood trend through 2026-12-31 UTC.

Compare the following SHA-256 across runs at the same size. It covers ordered
query results and normalized text for every entry. The final column gives the
six prefix hit counts. The tinybench total also includes verification and
setup, so use the paired columns for timings. The ordinary index suite reuses
entries for hot queries. The 24-word vocabulary makes the two common words
match almost every note. The date suffix tests increasingly selective input.
The PRNG seed is fixed, mood scores span -2 through 2 and cached tags use
Obsidian's object shape. Modules and process-wide caches survive between
samples. Filesystem reads, metadata parsing and host event delivery are mocked.

## Checks outside the paired timings

Each sample compares every UTC date and mood score with the fixed seed's
December 25–31 values (`-1, -1, -2, 0, 0, 1, -1`). This check runs after the
statistics timer stops. Update the independent fixture if the generator changes.

Once before the benchmark, a separate two-note index checks special headings
and Freewrite excerpts, local percent decoding, preservation of an encoded
remote URL, and a combined text and image query. Both notes have the same
frontmatter date. Fixed timestamps make the newer mood win even though it sorts
first by path, and the previous day must have no score. These notes never
enter the timed vault or its search digest.

## Repeated renders

Run the focused JSDOM benchmark from the repository root with
`npx vitest bench --config bench/vitest.config.ts --run rerender`. The full
benchmark commands above include it too. The fixture has fixed dimensions
at both vault sizes. Each `rerender` row contains the median in milliseconds
of 21 synchronous repaints after five untimed warmup repaints. The separate
first paint and one instrumented repaint precede warmup. Read the JSON rows
for comparisons. Tinybench's outer sample includes setup and verification.

- Timeline calls the real `renderList` for 50 text cards spanning two months.
  Calendar calls `render` on December 2026 with 31 written days and mood
  buttons, including the navigation header, weekdays and leading blanks.
- `changed` alternates one entry's mood and updates its title before every
  sample. The calendar shows its mood. The unchanged case keeps every input
  stable. Each repaint checks the count and the affected title or mood.
- `first` and `repeat` count document.createElement calls over each entire
  render path, plus addEventListener calls inside the results list, pending
  draft area or calendar grid, including descendants. This fixture has no
  draft. A filtered draft adds three listeners on its own sibling container.
  Header listeners and transient window listeners are excluded.
- Calendar counters also record calls to hasCachedSnapshot (`weatherProbes`)
  and Daily Notes configuration lookups (`dailyPaths`, one per resolved date).
  Instrumentation is removed before timing. Weather is disabled and every day
  has a primary note, so the current renderer skips both lookups. Timings
  combine those savings with DOM reuse and changes in event registration.
  They cannot isolate any one optimization.
- `base` uses git show at 30ee496 for journal-timeline-view.ts, plugin.ts
  (CalendarView) and touch-targets.ts. `current` reads these files from src.
  Both use current helper modules and the same Obsidian DOM shim. This
  compares real renderers without a forced rebuild or a checkout. The base
  commit must exist locally. Optionally set `BENCH_RENDER_BEFORE` to a trusted
  directory with those three filenames to include a saved pre-edit snapshot.
- The fixture excludes the index, filters, stats, media, online weather,
  On This Day, icon painting and host services. JSDOM has no layout or paint.

To include synchronous style and layout work, pass an installed Chromium
executable to the same fixture. For example on macOS run

```bash
node bench/rerender-browser.mjs "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
```

This loads styles.css in an isolated headless page at a 380px content width
and reads the root bounds after each render. The temporary page and browser
profile are removed on exit. Results include no frame presentation, vault
events, image decoding or Obsidian host behavior. Browser timers may round
sub-millisecond differences.

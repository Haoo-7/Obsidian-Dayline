import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

/**
 * Benchmark-only config. Kept out of `vitest.config.ts` so `npm test` never
 * pays for the synthetic vault, and so benchmark timings are not mixed into
 * the correctness suite.
 */
export default defineConfig({
  test: {
    dir: 'bench',
    include: ['**/*.bench.ts'],
    benchmark: {
      include: ['**/*.bench.ts'],
      warmupIterations: 3,
      iterations: 12,
      time: 500,
    },
  },
  resolve: {
    alias: {
      obsidian: fileURLToPath(new URL('../tests/stubs/obsidian.ts', import.meta.url)),
    },
  },
});

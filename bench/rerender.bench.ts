import { JSDOM } from 'jsdom';
import { bench } from 'vitest';
import { measure, rendererBundle } from './rerender.mjs';

const sources = { base: 'base', ...(process.env.BENCH_RENDER_BEFORE ? { before: process.env.BENCH_RENDER_BEFORE } : {}), current: 'current' };
const bundles = await Promise.all(Object.entries(sources).map(async ([name, source]) => [name, await rendererBundle(source)]));

// An async callback also keeps tinybench's sync/async probe from running the fixture.
bench('repeated synchronous renders (see rerender rows)', async () => {
  const dom = new JSDOM('<body></body>', { runScripts: 'outside-only', pretendToBeVisual: true });
  try {
    const renderers = Object.fromEntries(bundles.map(([name, code]) => [name, dom.window.eval(code + '\nrenderer')]));
    const run = dom.window.eval(`(${measure.toString()})`);
    for (const row of run(renderers)) console.log('rerender', JSON.stringify(row));
  } finally {
    dom.window.close();
  }
}, { throws: true, time: 0, iterations: 1, warmupTime: 0, warmupIterations: 0 });

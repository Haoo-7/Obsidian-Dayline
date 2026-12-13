// Usage: node bench/rerender-browser.mjs /path/to/chromium
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rendererBundle, measure } from './rerender.mjs';

const binary = process.argv[2];
if (!binary) throw Error('Pass a local Chromium executable');
const dir = mkdtempSync(join(tmpdir(), 'dayline-rerender-'));
try {
  const sources = { base: 'base', ...(process.env.BENCH_RENDER_BEFORE ? { before: process.env.BENCH_RENDER_BEFORE } : {}), current: 'current' };
  const scripts = [];
  for (const [name, source] of Object.entries(sources)) {
    writeFileSync(join(dir, name + '.js'), await rendererBundle(source) + `\nwindow.${name}Renderer = renderer;`);
    scripts.push(`<script src="${name}.js"></script>`);
  }
  const page = join(dir, 'index.html');
  const names = Object.keys(sources).map(name => `${name}: window.${name}Renderer`).join(', ');
  writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>${readFileSync('styles.css', 'utf8')}</style>
    <body><pre id="rows"></pre>${scripts.join('')}
    <script>try {
      const rows = (${measure.toString()})({${names}}, true);
      document.querySelector('#rows').textContent = JSON.stringify({ agent: navigator.userAgent, rows });
    } catch (error) { document.querySelector('#rows').textContent = error.stack; }</script>`);
  const html = execFileSync(binary, ['--headless', '--disable-background-networking', '--no-first-run',
    '--disable-extensions', '--no-default-browser-check', '--disable-sync',
    '--user-data-dir=' + join(dir, 'profile'), '--dump-dom', pathToFileURL(page).href],
  { encoding: 'utf8', timeout: 60000, maxBuffer: 4 * 1024 * 1024 });
  const result = html.match(/<pre id="rows">([\s\S]*?)<\/pre>/)?.[1];
  if (!result?.startsWith('{')) throw Error(result || 'No browser results');
  const { agent, rows } = JSON.parse(result);
  console.log(agent);
  for (const row of rows) console.log('rerender', JSON.stringify(row));
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
}

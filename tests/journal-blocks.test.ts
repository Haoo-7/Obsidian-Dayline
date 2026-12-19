// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MarkdownRenderChild, Plugin } from 'obsidian';
import type DaylinePlugin from '../src/plugin';
import { registerJournalBlocks } from '../src/journal-blocks';

vi.mock('obsidian', () => ({
  MarkdownRenderChild: class {
    register(callback: () => void) { this.unload = callback; }
    unload() {}
  },
  parseYaml: (source: string) => source ? JSON.parse(source) : null,
}));

function setup() {
  const handlers = new Map<string, Parameters<Plugin['registerMarkdownCodeBlockProcessor']>[1]>();
  const entries = ['2024-02-29', '2025-02-28'].map(date => ({
    date, path: `${date}.md`, title: `Journal ${date}`, attachments: ['photo.jpg'], excerpt: 'A walk.',
  }));
  const unsubscribe = vi.fn();
  let notify: () => void;
  let unload: () => void;
  const plugin = {
    settings: { displayLanguage: 'en', weatherTimezone: 'UTC' },
    register: (callback: () => void) => { unload = callback; },
    registerMarkdownCodeBlockProcessor: (name: string, handler: Parameters<Plugin['registerMarkdownCodeBlockProcessor']>[1]) => {
      handlers.set(name, handler);
    },
    journalIndex: {
      isReady: true,
      subscribe: vi.fn((callback: () => void) => { notify = callback; return unsubscribe; }),
      getEntries: () => entries,
      getEntriesInDateRange: (from: string, to: string) => entries.filter(e => e.date >= from && e.date <= to),
      getEntry: (path: string) => entries.find(e => e.path === path),
    },
    openJournalPath: vi.fn(async () => {}),
    ensureJournalIndexReady: vi.fn(async () => {}),
    thumbnailService: { loadFirst: vi.fn(async () => ({ url: 'photo.jpg' })) },
  };
  registerJournalBlocks(plugin as unknown as DaylinePlugin);
  function mount(block: string, source = '') {
    const el = document.body.createDiv();
    let child: MarkdownRenderChild;
    const context = { addChild: (component: MarkdownRenderChild) => { child = component; } };
    const handler = handlers.get(block)!;
    void handler(source, el, context as Parameters<typeof handler>[2]);
    return { el, close: () => child.unload() };
  }
  return { mount, plugin, entries, unsubscribe, notify: () => notify(), unload: () => unload() };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-02-28T23:59:30Z'));
});

afterEach(() => {
  vi.useRealTimers();
  document.body.empty();
});

describe('Dayline Markdown blocks', () => {
  it('shares the index, opens the selected leap day and releases subscriptions with the last block', () => {
    const { mount, plugin, notify, entries, unsubscribe, unload } = setup();
    const stats = mount('dayline-stats');
    const calendar = mount('dayline-heatmap', '{"year":2024}');
    expect(calendar.el.querySelectorAll('[data-date]')).toHaveLength(366);
    calendar.el.querySelector<HTMLButtonElement>('[data-date="2024-02-29"]')!.click();
    expect(plugin.openJournalPath).toHaveBeenCalledWith('2024-02-29.md');
    expect(plugin.journalIndex.subscribe).toHaveBeenCalledTimes(1);
    expect(stats.el.querySelector('strong')?.textContent).toBe('2');
    calendar.close();
    expect(unsubscribe).not.toHaveBeenCalled();
    entries.pop();
    notify();
    expect(stats.el.querySelector('strong')?.textContent).toBe('1');
    expect(calendar.el.querySelector('[data-date]')).toBeNull();
    unload();
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('uses the existing leap-day rule and rolls over at midnight even when no file changes', async () => {
    const { mount, plugin, unload } = setup();
    const memories = mount('dayline-on-this-day', '{"limit":1,"showCover":false}');
    const all = mount('dayline-on-this-day');
    await vi.advanceTimersByTimeAsync(0);
    expect(memories.el.querySelectorAll('button')).toHaveLength(1);
    expect(all.el.querySelectorAll('button')).toHaveLength(2);
    expect(memories.el.querySelector('img')).toBeNull();
    expect(all.el.querySelectorAll('img')).toHaveLength(2);
    memories.el.querySelector('button')!.click();
    expect(plugin.openJournalPath).toHaveBeenCalledWith('2025-02-28.md');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(memories.el.querySelector('button')).toBeNull();
    expect(all.el.textContent).toContain('No memories');
    unload();
  });

  it('ignores a late index result after the note closes', async () => {
    const { mount, plugin, unsubscribe } = setup();
    plugin.journalIndex.isReady = false;
    const stats = mount('dayline-stats');
    stats.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(stats.el.textContent).toBe('');
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it('isolates bad options from valid blocks in the same note', () => {
    const { mount, unload } = setup();
    expect(mount('dayline-heatmap', '{"year":-1}').el.textContent).toContain('year');
    expect(mount('dayline-stats').el.querySelector('strong')?.textContent).toBe('2');
    unload();
  });
});

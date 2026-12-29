// @vitest-environment jsdom
// @ts-nocheck
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RELEASE_NOTES_SECTION_TITLES,
  RELEASE_NOTES_LOCAL_STORAGE_KEY,
  buildReleaseNotesMarkdown,
  higherShownVersion,
  linkifyIssueReferences,
  parseReleaseNotesChangelog,
  prefersChineseReleaseNotes,
  resolveAutoShowDecision,
} from '../src/release-notes';
import { SUPPORTED_DISPLAY_LANGUAGES, t } from '../src/i18n';
import * as i18nModule from '../src/i18n';
import * as settingsBrandModule from '../src/settings-brand';
import * as releaseNotesSponsorModule from '../src/release-notes-sponsor';

const CHANGELOG = readFileSync(join(process.cwd(), 'CHANGELOG.md'), 'utf8');

describe('release notes changelog parsing', () => {
  const parts = parseReleaseNotesChangelog(CHANGELOG);

  it('parses every version in the repository changelog without throwing', () => {
    expect(parts.length).toBeGreaterThan(60);
    const versions = new Set(parts.map((part) => part.version));
    expect(versions.has('2.13.1')).toBe(true);
    expect(versions.has('2.13.0')).toBe(true);
    expect(versions.has('2.7.0')).toBe(true);
    expect(versions.has('1.0.0')).toBe(true);
    // Newest first, matching the top-most release heading in CHANGELOG.md.
    const topVersion = /^##\s+v?(\d+\.\d+\.\d+)/m.exec(CHANGELOG)?.[1];
    expect(parts[0].version).toBe(topVersion);
  });

  it('pairs English and Chinese halves for releases that have both', () => {
    const latest = parts.filter((part) => part.version === '2.13.1');
    expect(latest.map((part) => part.language).sort()).toEqual(['en', 'zh']);
    const zh = latest.find((part) => part.language === 'zh')!;
    expect(zh.date).toBe('2026-11-03');
    expect(zh.intro).toContain('日记现在会按配置的完整路径');
    expect(zh.intro).not.toContain('Daily notes now open');

    // 2.7.0 uses two `##` blocks, the second with fullwidth parentheses.
    const v270 = parts.filter((part) => part.version === '2.7.0');
    expect(v270.map((part) => part.language).sort()).toEqual(['en', 'zh']);
    expect(JSON.stringify(v270.find((part) => part.language === 'zh'))).toContain('显示语言设置提供九种语言');
  });

  it('strips verification, release assets and maintainer notes', () => {
    for (const part of parts) {
      expect(part.intro).not.toContain('npm run typecheck');
      expect(part.intro).not.toContain('npm test');
      expect(part.intro).not.toContain('Release assets');
      const kinds = part.sections.map((s) => s.kind);
      expect(kinds).not.toContain('verification');
      for (const section of part.sections) {
        expect(section.markdown).not.toContain('npm run typecheck');
      }
    }
  });

  it('keeps Added before Fixed/Changed regardless of source order', () => {
    // 2.13.1 writes Fixed before Changed in the file.
    const en = parts.find((part) => part.version === '2.13.1' && part.language === 'en')!;
    expect(en.sections.map((s) => s.kind)).toEqual(['changed', 'fixed']);
  });

  it('links explicit issue references without turning hex colors into links', () => {
    const linked = buildReleaseNotesMarkdown(parts, { fromVersion: null, toVersion: '2.13.1', displayLanguage: 'zh' });
    expect(linked.markdown).toContain('修复 [#4](https://github.com/Haoo-7/Obsidian-Dayline/issues/4)。');
    expect(linked.markdown).not.toContain('修复 #4');

    const prose = linkifyIssueReferences('Fixes #4. 修复 #12、颜色 `#123` 和 #123 保持原样。\n```\nFixes #9\n```');
    expect(prose).toContain('Fixes [#4](https://github.com/Haoo-7/Obsidian-Dayline/issues/4).');
    expect(prose).toContain('修复 [#12](https://github.com/Haoo-7/Obsidian-Dayline/issues/12)、');
    expect(prose).toContain('`#123` 和 #123 保持原样');
    expect(prose).toContain('```\nFixes #9\n```');
  });

  it('leaves multi-backtick inline code and tilde fences untouched', () => {
    const md = 'Fixes #1 and ``Fixes #2`` and ```Fixes #3``` and `Fixes #4`.\n~~~~\nFixes #5\n~~~~\n修复 #6';
    const out = linkifyIssueReferences(md, 'https://example.com/repo');
    expect(out).toContain('Fixes [#1](https://example.com/repo/issues/1)');
    expect(out).toContain('``Fixes #2``');
    expect(out).toContain('```Fixes #3```');
    expect(out).toContain('`Fixes #4`');
    expect(out).toContain('~~~~\nFixes #5\n~~~~');
    expect(out).toContain('修复 [#6](https://example.com/repo/issues/6)');
  });
});

describe('release notes language selection and interval range', () => {
  const parts = parseReleaseNotesChangelog(CHANGELOG);

  it('uses Chinese notes for zh and zh-tw, English for all other nine languages', () => {
    expect(prefersChineseReleaseNotes('zh')).toBe(true);
    expect(prefersChineseReleaseNotes('zh-tw')).toBe(true);
    expect(prefersChineseReleaseNotes('en')).toBe(false);
    expect(prefersChineseReleaseNotes('ja')).toBe(false);

    const zh = buildReleaseNotesMarkdown(parts, { fromVersion: null, toVersion: '2.13.1', displayLanguage: 'zh' });
    expect(zh.found).toBe(true);
    expect(zh.versions).toEqual(['2.13.1']);
    expect(zh.markdown).toContain('### 修复');
    expect(zh.markdown).toContain('日历路径与每日笔记配置一致');

    const ja = buildReleaseNotesMarkdown(parts, { fromVersion: null, toVersion: '2.13.1', displayLanguage: 'ja' });
    expect(ja.markdown).toContain(RELEASE_NOTES_SECTION_TITLES.ja.fixed); // localized headings over English text
    expect(ja.markdown).not.toContain('日历路径与每日笔记配置一致');
  });

  it('localizes section headings for English-only notes in non-Chinese UIs', () => {
    const fr = buildReleaseNotesMarkdown(parts, { fromVersion: null, toVersion: '2.13.1', displayLanguage: 'fr' });
    expect(fr.markdown).toContain('### Corrigé');
    expect(fr.markdown).toContain('### Modifié');
    expect(fr.markdown).not.toContain('### Fixed');
  });

  it('returns every version strictly inside (fromVersion, toVersion]', () => {
    const jump = buildReleaseNotesMarkdown(parts, {
      fromVersion: '2.12.0',
      toVersion: '2.13.1',
      displayLanguage: 'zh',
    });
    expect(jump.versions).toEqual(['2.13.1', '2.13.0']);
    expect(jump.markdown).not.toContain('2.12.0');
  });

  it('caps long jump upgrades and reports truncation', () => {
    const jump = buildReleaseNotesMarkdown(parts, {
      fromVersion: '2.8.0',
      toVersion: '2.13.1',
      displayLanguage: 'en',
      maxVersions: 3,
    });
    expect(jump.versions).toEqual(['2.13.1', '2.13.0', '2.12.0']);
    expect(jump.truncated).toBe(true);
  });

  it('supports a manual recent-N view via recentVersions without slicing to a single version', () => {
    const manual = buildReleaseNotesMarkdown(parts, {
      fromVersion: null,
      toVersion: '2.13.1',
      displayLanguage: 'zh',
      recentVersions: 2,
    });
    expect(manual.versions).toEqual(['2.13.1', '2.13.0']);
    expect(manual.truncated).toBe(false);

    // Automatic first-upgrade (fromVersion null without recentVersions) still shows only the current version.
    const firstAuto = buildReleaseNotesMarkdown(parts, {
      fromVersion: null,
      toVersion: '2.13.1',
      displayLanguage: 'zh',
    });
    expect(firstAuto.versions).toEqual(['2.13.1']);
  });

  it('falls back to English body when a Chinese version had no Chinese notes', () => {
    const legacy = buildReleaseNotesMarkdown(parts, { fromVersion: null, toVersion: '2.0.0', displayLanguage: 'zh' });
    expect(legacy.found).toBe(true);
    expect(legacy.markdown).toContain('Added a TypeScript journal index');
    expect(legacy.markdown).toContain('### 新增');
  });

  it('keeps localized section titles available for every supported UI language', () => {
    for (const lang of SUPPORTED_DISPLAY_LANGUAGES) {
      const titles = RELEASE_NOTES_SECTION_TITLES[lang];
      expect(Object.keys(titles).sort()).toEqual(Object.keys(RELEASE_NOTES_SECTION_TITLES.en).sort());
      for (const title of Object.values(titles)) expect(title.length).toBeGreaterThan(0);
      expect(t({ displayLanguage: lang }, 'releaseNotesCommand')).not.toBe('releaseNotesCommand');
      expect(t({ displayLanguage: lang }, 'releaseNotesGotIt')).toBeTruthy();
    }
  });
});

describe('release notes auto-show decision', () => {
  const base = { currentVersion: '2.14.0', hasPersistedSettings: true, enabled: true };

  it('marks silently on a brand-new install so onboarding is undisturbed', () => {
    expect(resolveAutoShowDecision({ ...base, hasPersistedSettings: false })).toEqual({ action: 'mark', version: '2.14.0' });
  });

  it('shows only the current version when an existing install upgrades for the first time after this feature ships', () => {
    expect(resolveAutoShowDecision(base)).toEqual({ action: 'show', fromVersion: null, toVersion: '2.14.0' });
  });

  it('shows the version interval on subsequent upgrades', () => {
    expect(resolveAutoShowDecision({ ...base, lastShownVersion: '2.13.1' }))
      .toEqual({ action: 'show', fromVersion: '2.13.1', toVersion: '2.14.0' });
  });

  it('never auto-shows on same-version reload or downgrade', () => {
    expect(resolveAutoShowDecision({ ...base, lastShownVersion: '2.14.0' }).action).toBe('skip');
    expect(resolveAutoShowDecision({ ...base, lastShownVersion: '2.15.0' }).action).toBe('skip');
  });

  it('advances the marker silently when auto-display is disabled so re-enabling does not replay old releases', () => {
    expect(resolveAutoShowDecision({ ...base, lastShownVersion: '2.10.0', enabled: false }))
      .toEqual({ action: 'mark', version: '2.14.0' });
    expect(resolveAutoShowDecision({ ...base, hasPersistedSettings: false, enabled: false }))
      .toEqual({ action: 'mark', version: '2.14.0' });
  });

  it('takes the higher version between synced settings and device-local storage', () => {
    expect(higherShownVersion('2.12.0', '2.13.1')).toBe('2.13.1');
    expect(higherShownVersion('v2.14.0', '2.13.1')).toBe('2.14.0');
    expect(higherShownVersion(undefined, '2.13.1')).toBe('2.13.1');
    expect(higherShownVersion('garbage', undefined)).toBeNull();

    // Another device already saw 2.14.0 through synced data.json: this device stays quiet.
    expect(resolveAutoShowDecision({ ...base, lastShownVersion: '2.14.0', localLastShownVersion: '2.13.0' }).action).toBe('skip');
  });

  it('never auto-shows on a fresh install even if local storage still has an older version marker', () => {
    expect(resolveAutoShowDecision({ ...base, hasPersistedSettings: false, localLastShownVersion: '2.13.1' }))
      .toEqual({ action: 'mark', version: '2.14.0' });
    expect(resolveAutoShowDecision({ ...base, hasPersistedSettings: false, localLastShownVersion: '2.14.0' }))
      .toEqual({ action: 'skip' });
    expect(resolveAutoShowDecision({ ...base, hasPersistedSettings: false, localLastShownVersion: '2.15.0' }))
      .toEqual({ action: 'skip' });
  });
});

describe('release notes local markdown snippets', () => {
  it('parses a --- separated bilingual section with only user categories', () => {
    const md = [
      '# Changelog',
      '',
      '## 9.9.9 (2026-12-31)',
      '',
      'Intro EN.',
      '',
      '### Fixed',
      '- Fixed A',
      '',
      '### Verification',
      '- npm test',
      '',
      '---',
      '',
      '中文简介。',
      '',
      '### 新增',
      '- 新功能 B',
      '',
      '### 发布资源',
      '- dayline.zip',
    ].join('\n');
    const parts = parseReleaseNotesChangelog(md);
    const en = buildReleaseNotesMarkdown(parts, { fromVersion: null, toVersion: '9.9.9', displayLanguage: 'en' });
    const zh = buildReleaseNotesMarkdown(parts, { fromVersion: null, toVersion: '9.9.9', displayLanguage: 'zh' });
    expect(en.markdown).toContain('Intro EN.');
    expect(en.markdown).toContain('Fixed A');
    expect(en.markdown).not.toContain('npm test');
    expect(zh.markdown).toContain('中文简介。');
    expect(zh.markdown).toContain('新功能 B');
    expect(zh.markdown).toContain('### 新增');
    expect(zh.markdown).not.toContain('dayline.zip');
  });

  it('uses section headings to keep a bilingual filename example in its English introduction', () => {
    const parts = parseReleaseNotesChangelog([
      '## 2.0.0', 'Support for 中文 filenames.', '### Added', '- New file picker',
      '---', '支持中文文件名。', '### 新增', '- 文件选择',
    ].join('\n'));
    expect(parts.find(part => part.language === 'en')?.intro).toBe('Support for 中文 filenames.');
    expect(parts.find(part => part.language === 'zh')?.intro).toBe('支持中文文件名。');
  });

  it('keeps 1.0.0 English bullets and Chinese 功能 section in separate language halves', () => {
    const parts = parseReleaseNotesChangelog(CHANGELOG);
    const en100 = parts.find((part) => part.version === '1.0.0' && part.language === 'en');
    const zh100 = parts.find((part) => part.version === '1.0.0' && part.language === 'zh');
    expect(en100).toBeDefined();
    expect(zh100).toBeDefined();
    expect(JSON.stringify(en100)).toContain('Monthly calendar in left sidebar');
    expect(JSON.stringify(en100)).not.toContain('左侧侧边栏月历视图');
    expect(JSON.stringify(zh100)).toContain('左侧侧边栏月历视图');
    expect(JSON.stringify(zh100)).not.toContain('Monthly calendar in left sidebar');

    const zhView = buildReleaseNotesMarkdown(parts, { fromVersion: null, toVersion: '1.0.0', displayLanguage: 'zh' });
    expect(zhView.found).toBe(true);
    expect(zhView.markdown).toContain('左侧侧边栏月历视图');
    expect(zhView.markdown).not.toContain('Monthly calendar in left sidebar');
    expect(zhView.markdown).not.toContain('### 功能');
  });

  it('includes 改进 / Improved and Also included since sections while still dropping maintainer notes', () => {
    const md = [
      '## 2.17.1 (2026-12-20)',
      '',
      'English intro.',
      '',
      '### Added',
      '- Added item',
      '',
      '### Also included since 2.13.1',
      '- Also included highlight',
      '',
      '### Improved',
      '- Improved behavior',
      '',
      '### Notes',
      '- internal acceptance notes',
      '',
      '---',
      '',
      '中文简介。',
      '',
      '### 新增',
      '- 新增条目',
      '',
      '### 从 2.13.1 升级还可体验',
      '- 跨版本亮点',
      '',
      '### 改进',
      '- 年报入口移到菜单里',
      '',
      '### 备注',
      '- 内部验收备注',
    ].join('\n');
    const parts217 = parseReleaseNotesChangelog(md);
    const en = buildReleaseNotesMarkdown(parts217, { fromVersion: null, toVersion: '2.17.1', displayLanguage: 'en' });
    const zh = buildReleaseNotesMarkdown(parts217, { fromVersion: null, toVersion: '2.17.1', displayLanguage: 'zh' });

    expect(en.markdown).toContain('Added item');
    expect(en.markdown).toContain('Also included highlight');
    expect(en.markdown).toContain('Improved behavior');
    expect(en.markdown).not.toContain('internal acceptance notes');

    expect(zh.markdown).toContain('新增条目');
    expect(zh.markdown).toContain('跨版本亮点');
    expect(zh.markdown).toContain('年报入口移到菜单里');
    expect(zh.markdown).not.toContain('内部验收备注');
    expect(zh.markdown).not.toContain('### 改进');
  });

  it('handles four-backtick fences, code-block headings, separators and non-English comments', () => {
    const md = [
      '## 2.16.1 (2026-12-19)',
      '',
      'Embed blocks in any note.',
      '',
      '### Added',
      '- `dayline-stats` embed.',
      '',
      '````markdown',
      '```dayline-stats',
      '```',
      '',
      '```dayline-heatmap',
      '```',
      '---',
      '## 99.99.99 fake heading inside fence',
      '### 修复',
      '- 代码块里的中文注释不应改变段落语言',
      '````',
      '',
      '### Fixed',
      '- Fixed a follow-up bug after the code fence.',
      '',
      '---',
      '',
      '在任意笔记中嵌入模块。',
      '',
      '### 新增',
      '- `dayline-stats` 嵌入模块。',
      '',
      '---',
      '```yaml',
      'title: 示例 --- 标题',
      '```',
    ].join('\n');
    const parts216 = parseReleaseNotesChangelog(md);
    const enPart = parts216.find((p) => p.version === '2.16.1' && p.language === 'en');
    expect(parts216.filter((p) => p.version === '99.99.99')).toHaveLength(0);
    expect(enPart).toBeDefined();

    const en = buildReleaseNotesMarkdown(parts216, { fromVersion: null, toVersion: '2.16.1', displayLanguage: 'en' });
    const zh = buildReleaseNotesMarkdown(parts216, { fromVersion: null, toVersion: '2.16.1', displayLanguage: 'zh' });
    expect(en.markdown).toContain('```dayline-stats');
    expect(en.markdown).toContain('```dayline-heatmap');
    expect(en.markdown).toContain('代码块里的中文注释不应改变段落语言');
    expect(en.markdown).toContain('Fixed a follow-up bug after the code fence.');
    expect(en.markdown).not.toContain('在任意笔记中嵌入模块。');

    expect(zh.markdown).toContain('在任意笔记中嵌入模块。');
    expect(zh.markdown).toContain('title: 示例 --- 标题');
    expect(en.markdown).not.toContain('title: 示例 --- 标题');
    expect(zh.markdown).not.toContain('Fixed a follow-up bug after the code fence.');
  });
});

/* ------------------------------------------------------------------------ *
 * Plugin integration: evaluated from src/plugin.ts with a stubbed `require`
 * (same pattern as tests/plugin-refresh-lifecycle.test.ts).
 * ------------------------------------------------------------------------ */

const obsidianModalInstances: any[] = [];
const liveRnPlugins: any[] = [];
class StubComponent {
  loaded = false;
  unloadCount = 0;
  load() { this.loaded = true; }
  unload() { this.loaded = false; this.unloadCount += 1; }
}
class StubModal {
  app: any;
  modalEl: HTMLElement;
  titleEl: HTMLElement;
  contentEl: HTMLElement;
  isOpen = false;
  constructor(app: any) {
    this.app = app;
    this.modalEl = document.createElement('div');
    this.titleEl = document.createElement('div');
    this.contentEl = document.createElement('div');
    this.modalEl.appendChild(this.titleEl);
    this.modalEl.appendChild(this.contentEl);
    obsidianModalInstances.push(this);
  }
  open() {
    this.isOpen = true;
    document.body.appendChild(this.modalEl);
    this.onOpen();
  }
  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.onClose();
    this.modalEl.remove();
  }
}

function loadHarness(overrides: Record<string, unknown> = {}) {
  const source = readFileSync(join(process.cwd(), 'src/plugin.ts'), 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const obsidianMock = {
    Plugin: class {}, ItemView: class {}, TFile: class {}, Modal: StubModal, Menu: class {},
    Notice: class {}, addIcon: vi.fn(), removeIcon: vi.fn(), setIcon: vi.fn(), openExternalLink: vi.fn(),
    MarkdownRenderer: { render: vi.fn(async (_app, md, el) => {
      el.textContent = md;
      // Approximate rendered headings so section assertions can read text.
      md.split('\n').filter((l: string) => l.startsWith('### ')).forEach((h: string) => {
        const node = document.createElement('h3');
        node.textContent = h.slice(4);
        el.appendChild(node);
      });
    }) },
    Component: StubComponent,
    Platform: { isMobile: false, isDesktop: true }, normalizePath: (p: string) => p,
    requireApiVersion: () => true,
  };
  let modalExports: any = null;
  const requireStub = (id: string) => {
    if (id === 'obsidian') return obsidianMock;
    if (id === './i18n') return i18nModule;
    if (id === './release-notes-modal') {
      if (!modalExports) {
        const modalSrc = readFileSync(join(process.cwd(), 'src/release-notes-modal.ts'), 'utf8');
        const out = ts.transpileModule(modalSrc, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
        const m = { exports: {} as any };
        new Function('require', 'module', 'exports', out)((dep: string) => {
          if (dep === 'obsidian') return obsidianMock;
          if (dep === './i18n') return i18nModule;
          if (dep === './settings-support') return { SUPPORT_REPOSITORY_URL: 'https://github.com/Haoo-7/Obsidian-Dayline' };
          if (dep === './settings-brand') return settingsBrandModule;
          if (dep === './release-notes-sponsor') return releaseNotesSponsorModule;
          if (dep.includes('dayline-logo.svg')) return { default: readFileSync(join(process.cwd(), 'assets/dayline-logo.svg'), 'utf8') };
          if (dep.includes('dayline-wordmark-compact.svg')) return { default: readFileSync(join(process.cwd(), 'assets/dayline-wordmark-compact.svg'), 'utf8') };
          if (dep.endsWith('.jpg') || dep.endsWith('.png')) return { default: 'data:image/png;base64,AAAA' };
          return {};
        }, m, m.exports);
        modalExports = m.exports;
      }
      return modalExports;
    }
    if (id.endsWith('CHANGELOG.md?raw')) return CHANGELOG;
    if (Object.prototype.hasOwnProperty.call(overrides, id)) return overrides[id];
    return new Proxy({}, { get: () => vi.fn() });
  };
  const module = { exports: {} as any };
  new Function('require', 'module', 'exports', transpiled)(requireStub, module, module.exports);
  return module.exports.default as any;
}

const REAL_RELEASE_NOTES = {
  ...await import('../src/release-notes'),
};
const REAL_WEATHER_MANUAL = await vi.importActual('../src/weather-manual');
const REAL_ONBOARDING_TOUR = await vi.importActual('../src/onboarding-tour');

function createPluginForRn(options: {
  data?: Record<string, unknown> | null;
  localVersion?: string | null;
  localStorage?: Record<string, unknown>;
  overrides?: Record<string, unknown>;
} = {}) {
  const dataRef = { current: options.data === undefined ? { displayLanguage: 'zh', onboardingSeenVersion: 1 } : options.data };
  const localStore: Record<string, unknown> = options.localStorage || {};
  if (options.localVersion !== undefined && options.localVersion !== null) {
    localStore['dayline-journal:last-shown-release-notes-version'] = options.localVersion;
  }
  const PluginClass = loadHarness({
    './release-notes': REAL_RELEASE_NOTES,
    './onboarding-tour': REAL_ONBOARDING_TOUR,
    './weather-manual': REAL_WEATHER_MANUAL,
    ...(options.overrides || {}),
  });
  const plugin = Object.create(PluginClass.prototype);
  plugin.app = {
    loadLocalStorage: vi.fn((key: string) => localStore[key] ?? null),
    saveLocalStorage: vi.fn((key: string, value: unknown) => { localStore[key] = value; }),
    setting: { close: vi.fn() },
    workspace: { containerEl: document.body },
  };
  plugin.manifest = { version: '2.14.0' };
  plugin.loadData = vi.fn(async () => dataRef.current);
  plugin.saveData = vi.fn(async (data: unknown) => { dataRef.current = JSON.parse(JSON.stringify(data)); });
  plugin.settings = {};
  plugin._onboardingTour = null;
  plugin._onboardingStartedFresh = false;
  liveRnPlugins.push(plugin);
  return { plugin, dataRef, localStore };
}

describe('plugin release notes lifecycle', () => {
  beforeEach(() => {
    obsidianModalInstances.length = 0;
    document.body.innerHTML = '';
  });

  afterEach(() => {
    for (const plugin of liveRnPlugins.splice(0)) {
      window.clearTimeout(plugin._releaseNotesTimer);
      plugin._unloading = true;
    }
    vi.useRealTimers();
  });

  it('shows an upgraded install the current release notes once and marks it read only after close', async () => {
    const { plugin, dataRef } = createPluginForRn({
      data: { displayLanguage: 'zh', onboardingSeenVersion: 1 },
      localVersion: null,
    });
    plugin.settings = { displayLanguage: 'zh', onboardingSeenVersion: 1, showReleaseNotesOnUpdate: true };
    plugin._hasPersistedSettings = true;
    // No marker anywhere -> first post-feature upgrade.
    plugin.manifest.version = '2.13.1';

    await plugin._maybeShowReleaseNotesOnStartup();
    expect(obsidianModalInstances).toHaveLength(1);
    const modal = obsidianModalInstances[0];
    expect(modal.isOpen).toBe(true);
    expect(modal.modalEl.getAttribute('aria-label')).toBe('Dayline v2.13.1 更新日志');
    expect(modal.titleEl.querySelector('.dayline-rn-brand svg.dayline-settings-brand-mark')).not.toBeNull();
    expect(modal.titleEl.querySelector('.dayline-rn-brand svg.dayline-settings-brand-wordmark')).not.toBeNull();
    expect(modal.titleEl.querySelector('.dayline-rn-brand-title')?.textContent).toBe('v2.13.1 · 更新日志');
    expect(modal.contentEl.textContent).toContain('日历路径与每日笔记配置一致');
    expect(modal.contentEl.textContent).toContain('[#4](https://github.com/Haoo-7/Obsidian-Dayline/issues/4)');
    expect(modal.contentEl.textContent).not.toContain('npm run typecheck');
    // Closing is what persists the read marker.
    expect(plugin.saveData).not.toHaveBeenCalled();

    modal.close();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(dataRef.current.lastShownReleaseNotesVersion).toBe('2.13.1');
    expect(plugin.settings.lastShownReleaseNotesVersion).toBeUndefined();

    // A second startup on the same version does nothing.
    plugin._releaseNotesAttempted = false;
    await plugin._maybeShowReleaseNotesOnStartup();
    expect(obsidianModalInstances).toHaveLength(1);
  });

  it('does not create data.json on a fresh install before onboarding finishes', async () => {
    const { plugin, dataRef } = createPluginForRn({ data: null });
    plugin.settings = { displayLanguage: 'zh', onboardingSeenVersion: undefined };
    plugin._hasPersistedSettings = false;
    plugin.manifest.version = '2.14.0';

    await plugin._maybeShowReleaseNotesOnStartup();
    expect(obsidianModalInstances).toHaveLength(0);
    expect(dataRef.current).toBeNull();
    expect(plugin.saveData).not.toHaveBeenCalled();
    expect(plugin.app.saveLocalStorage).toHaveBeenCalledWith('dayline-journal:last-shown-release-notes-version', '2.14.0');
  });

  it('respects the showReleaseNotesOnUpdate=false switch and still advances the marker', async () => {
    const { plugin, dataRef } = createPluginForRn({ data: { displayLanguage: 'zh', onboardingSeenVersion: 1, lastShownReleaseNotesVersion: '2.13.0' } });
    plugin.settings = { displayLanguage: 'zh', onboardingSeenVersion: 1, showReleaseNotesOnUpdate: false };
    plugin._hasPersistedSettings = true;

    await plugin._maybeShowReleaseNotesOnStartup();
    expect(obsidianModalInstances).toHaveLength(0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(dataRef.current.lastShownReleaseNotesVersion).toBe('2.14.0');
  });

  it('opens manual release notes from the command/settings method showing recent releases without changing the read marker', async () => {
    const { plugin, dataRef, localStore } = createPluginForRn({
      localVersion: '2.12.0',
      data: { displayLanguage: 'zh', onboardingSeenVersion: 1, lastShownReleaseNotesVersion: '2.13.0' },
    });
    await plugin.loadSettings();
    plugin.manifest.version = '2.13.1';

    const opened = plugin.openReleaseNotes();
    expect(opened).toBe(true);
    expect(plugin.app.setting.close).toHaveBeenCalled();
    expect(obsidianModalInstances).toHaveLength(1);
    expect(obsidianModalInstances[0].isOpen).toBe(true);
    expect(obsidianModalInstances[0].contentEl.textContent).toContain('2.13.1');
    expect(obsidianModalInstances[0].contentEl.textContent).toContain('2.13.0');
    expect(obsidianModalInstances[0].contentEl.textContent).toContain('2.12.0');
    obsidianModalInstances[0].close();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(dataRef.current.lastShownReleaseNotesVersion).toBe('2.13.0');
    expect(localStore[RELEASE_NOTES_LOCAL_STORAGE_KEY]).toBe('2.12.0');
    expect(plugin.saveData).not.toHaveBeenCalled();
    expect(plugin.app.saveLocalStorage).not.toHaveBeenCalled();
  });

  it('schedules the update after marking an older install as onboarded', async () => {
    vi.useFakeTimers();
    const { plugin, dataRef } = createPluginForRn({
      data: { displayLanguage: 'zh' },
      localVersion: '2.13.0',
    });
    plugin.manifest.version = '2.13.1';
    await plugin.loadSettings();
    await plugin._maybeStartOnboardingTour();
    expect(dataRef.current.onboardingSeenVersion).toBe(1);
    expect(plugin._onboardingStartedFresh).toBe(false);
    await vi.advanceTimersByTimeAsync(1500);
    expect(obsidianModalInstances).toHaveLength(1);
    obsidianModalInstances[0].close();
    expect(plugin.openReleaseNotes()).toBe(true);
    obsidianModalInstances[1].close();
  });

  it('suppresses auto-popup while the onboarding tour is active', async () => {
    const { plugin } = createPluginForRn();
    plugin.settings = { displayLanguage: 'zh', onboardingSeenVersion: 1 };
    plugin._hasPersistedSettings = true;
    plugin._onboardingTour = {};
    await plugin._maybeShowReleaseNotesOnStartup();
    expect(plugin.app.saveLocalStorage).not.toHaveBeenCalled();
    expect(obsidianModalInstances).toHaveLength(0);
  });

  it('unloads the markdown Component on manual close', async () => {
    const { plugin } = createPluginForRn();
    plugin.settings = { displayLanguage: 'en', onboardingSeenVersion: 1 };
    plugin._hasPersistedSettings = true;
    plugin.manifest.version = '2.13.1';

    plugin.openReleaseNotes();
    expect(obsidianModalInstances).toHaveLength(1);
    const modal = obsidianModalInstances[0];
    // MarkdownRenderer ran through the mocked async renderer.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(modal.renderComponent?.loaded).toBe(true);
    modal.close();
    expect(modal.renderComponent).toBeNull();
    expect(plugin._releaseNotesModal).toBeNull();
  });

  function prepareUnload(plugin: any) {
    // Minimal stubs for onunload's other teardown paths.
    plugin.weatherCache = {};
    plugin.geocoderCache = {};
    plugin._weatherManualDeleted = new Set();
    plugin._exifPersistInFlight = new Map();
    plugin._removeExifDismissHandlers = vi.fn();
    plugin._endExifHover = vi.fn();
    plugin._removeAllOverlays = vi.fn();
    plugin._unbindCapabilityRefresh = vi.fn();
    plugin._removeCapabilityClasses = vi.fn();
    plugin.app = {
      ...plugin.app,
      workspace: { ...plugin.app.workspace, detachLeavesOfType: vi.fn(), offref: vi.fn() },
      vault: { offref: vi.fn() },
    };
  }

  it('does not mark release notes read when the modal closes because of plugin unload/reload', async () => {
    const { plugin, dataRef } = createPluginForRn({ data: { displayLanguage: 'zh', onboardingSeenVersion: 1 } });
    plugin.settings = { displayLanguage: 'zh', onboardingSeenVersion: 1, showReleaseNotesOnUpdate: true };
    plugin._hasPersistedSettings = true;
    plugin.manifest.version = '2.13.1';
    await plugin._maybeShowReleaseNotesOnStartup();
    const modal = obsidianModalInstances[0];
    expect(modal.isOpen).toBe(true);
    prepareUnload(plugin);
    await plugin.onunload();
    expect(modal.isOpen).toBe(false);
    expect(modal.renderComponent).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(dataRef.current?.lastShownReleaseNotesVersion).toBeUndefined();
    expect(plugin.app.saveLocalStorage).not.toHaveBeenCalled();
  });

  it('defers auto-open while another modal is on screen and shows once it clears', async () => {
    vi.useFakeTimers();
    const { plugin } = createPluginForRn({ localVersion: '2.13.0' });
    plugin.settings = { displayLanguage: 'zh', onboardingSeenVersion: 1, showReleaseNotesOnUpdate: true };
    plugin._hasPersistedSettings = true;
    plugin.manifest.version = '2.13.1';

    const cover = document.createElement('div');
    cover.className = 'modal-container';
    document.body.appendChild(cover);

    await plugin._maybeShowReleaseNotesOnStartup();
    expect(obsidianModalInstances).toHaveLength(0);
    expect(plugin._releaseNotesAttempted).toBeFalsy();
    expect(plugin._releaseNotesTimer).not.toBeNull();

    cover.remove();
    await vi.advanceTimersByTimeAsync(3500);
    expect(obsidianModalInstances).toHaveLength(1);
    expect(obsidianModalInstances[0].modalEl.getAttribute('aria-label')).toBe('Dayline v2.13.1 更新日志');
    expect(obsidianModalInstances[0].titleEl.querySelector('.dayline-rn-brand-title')?.textContent).toBe('v2.13.1 · 更新日志');
    obsidianModalInstances[0].close();
    vi.useRealTimers();
  });

  it('clears a scheduled release-notes timer when the plugin unloads', async () => {
    vi.useFakeTimers();
    const { plugin } = createPluginForRn();
    plugin.settings = { displayLanguage: 'zh', onboardingSeenVersion: 1 };
    const spy = vi.spyOn(plugin, '_maybeShowReleaseNotesOnStartup').mockResolvedValue(undefined);
    prepareUnload(plugin);
    const timerCount = vi.getTimerCount();
    plugin._scheduleReleaseNotesStartupCheck();
    expect(vi.getTimerCount()).toBe(timerCount + 1);
    await plugin.onunload();
    expect(plugin._releaseNotesTimer).toBeNull();
    await vi.advanceTimersByTimeAsync(5000);
    expect(spy).not.toHaveBeenCalled();
  });

  it('merges only valid semver markers and never writes garbage strings into data.json', async () => {
    const { plugin, dataRef } = createPluginForRn({
      data: { displayLanguage: 'zh', onboardingSeenVersion: 1, lastShownReleaseNotesVersion: 'invalid-99' },
      localVersion: '2.13.0',
    });
    plugin.settings = { displayLanguage: 'zh', onboardingSeenVersion: 1, showReleaseNotesOnUpdate: true };
    plugin._hasPersistedSettings = true;
    await plugin.loadSettings();

    expect(plugin._releaseNotesHighWater('2.9.0', '2.10.0')).toBe('2.10.0');
    expect(plugin._releaseNotesHighWater('invalid-99', '2.13.1')).toBe('2.13.1');

    await plugin._persistReleaseNotesVersion('2.14.0');
    expect(dataRef.current.lastShownReleaseNotesVersion).toBe('2.14.0');
    expect(plugin.settings.lastShownReleaseNotesVersion).toBeUndefined();
  });

  it.each(['finished', 'skipped'])('records the first version when onboarding is %s even with settings open', async (outcome) => {
    vi.useFakeTimers();
    const { plugin, localStore, dataRef } = createPluginForRn({ data: null });
    await plugin.loadSettings();
    plugin.ensureJournalIndexReady = vi.fn(async () => {});
    plugin._onboardingCopyValues = () => ({});
    plugin.startOnboardingTour = async () => {
      plugin._onboardingTour = plugin._createOnboardingHost();
      return true;
    };
    await plugin._maybeStartOnboardingTour();
    await vi.advanceTimersByTimeAsync(2000);
    expect(dataRef.current).toBeNull();
    expect(obsidianModalInstances).toHaveLength(0);

    plugin.app.setting.isOpen = true;
    plugin._onboardingTour.onEnd(outcome);
    await vi.advanceTimersByTimeAsync(20000);
    expect(plugin.saveData).toHaveBeenCalledTimes(1);
    expect(dataRef.current).toMatchObject({ onboardingSeenVersion: 1, lastShownReleaseNotesVersion: '2.14.0' });
    expect(localStore[RELEASE_NOTES_LOCAL_STORAGE_KEY]).toBe('2.14.0');

    const { plugin: restarted } = createPluginForRn({ data: dataRef.current, localStorage: localStore });
    await restarted.loadSettings();
    await restarted._maybeStartOnboardingTour();
    await vi.advanceTimersByTimeAsync(1500);
    expect(obsidianModalInstances).toHaveLength(0);
  });

  it('ignores hidden modal containers with compact display:none styles when checking blockers', () => {
    const { plugin } = createPluginForRn();
    const hidden = document.createElement('div');
    hidden.className = 'modal-container';
    hidden.setAttribute('style', 'display:none');
    document.body.appendChild(hidden);
    expect(plugin._hasBlockingModalForReleaseNotes()).toBe(false);

    hidden.setAttribute('style', 'display: block');
    expect(plugin._hasBlockingModalForReleaseNotes()).toBe(true);
    hidden.remove();

    plugin.app.setting.isOpen = true;
    expect(plugin._hasBlockingModalForReleaseNotes()).toBe(true);
    plugin.app.setting.isOpen = false;
    expect(plugin._hasBlockingModalForReleaseNotes()).toBe(false);
  });

});

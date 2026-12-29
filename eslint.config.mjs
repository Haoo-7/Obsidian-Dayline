import { defineConfig, globalIgnores } from 'eslint/config';
import obsidianmd from 'eslint-plugin-obsidianmd';
import tseslint from 'typescript-eslint';

// Newest community review layer, based on the scanner's documented adjustments:
// https://github.com/obsidianmd/eslint-plugin/blob/master/docs/configuration.md#community-plugin-scanner-configuration
const blockingRules = new Set([
  'no-eval',
  'no-implied-eval',
  '@typescript-eslint/no-implied-eval',
  'no-unsanitized/method',
  'no-unsanitized/property',
  'obsidianmd/regex-lookbehind',
  'obsidianmd/no-forbidden-elements',
  'obsidianmd/settings-tab/no-manual-html-headings',
  'obsidianmd/settings-tab/no-problematic-settings-headings',
  'obsidianmd/sample-names',
  'obsidianmd/no-sample-code',
  'obsidianmd/platform',
  'obsidianmd/no-plugin-as-component',
  'obsidianmd/detach-leaves',
  'obsidianmd/no-static-styles-assignment',
  'obsidianmd/no-view-references-in-plugin',
  'obsidianmd/no-unsupported-api',
]);

// Preserve the preset's file scopes, rule options and explicit overrides.
function reviewConfig(config) {
  if (!config.rules) return config;
  const rules = { ...config.rules };
  for (const [name, setting] of Object.entries(rules)) {
    const [severity, ...options] = Array.isArray(setting) ? setting : [setting];
    if (severity === 'off' || severity === 0) continue;
    const blocking = blockingRules.has(name) || name.startsWith('eslint-comments/');
    rules[name] = [blocking ? 'error' : 'warn', ...options];
  }
  return { ...config, rules };
}

export default defineConfig([
  globalIgnores([
    'node_modules', 'dist', 'build', 'pkg', 'test-vault', '**/.obsidian/**', '.pnpm-store',
    '**/*.{test,tests,spec,specs,e2e}.*', '**/{test,tests,__tests__,mocks,__mocks__,e2e,e2e-tests}/**',
    '**/testUtils**', '**/*.{cjs,mjs,cts,mts}', '**/vite*', '**/scripts/**', '**/docs/**',
    '**/{i18n,i18next,locale,locales,translations,l10n}/**', 'automation/**',
    '**/{wdio.conf,wdio.*.conf,playwright.config}.*',
    '**/{astro,babel,commitlint,docusaurus,esbuild,eslint,jest,oxlint,postcss,prettier,rolldown,rollup,stylelint,svelte,tailwind,tsdown,tsup,uno,webpack}.config.*',
    '**/{eslint,jest}.*.config.*', '**/jest.setup.*', '**/.{babelrc,eslintrc,mocharc,prettierrc}.*',
    // The scanner detects these bundles by their contents.
    'main.js', 'libheif-bundle.js', '**/*.min.js', '**/{dist,build,out,release}/**/*.js',
    // Local build artifacts and nested checkouts outside the submitted tree.
    'output/**', 'tablet-variant/**', '.claude/worktrees/**',
  ]),
  ...obsidianmd.configs.recommended.map(reviewConfig),
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: process.cwd() },
    },
  },
  {
    files: ['**/*.{ts,tsx,js,jsx}'],
    rules: {
      // The preset groups Function construction and console calls under one rule.
      'no-new-func': 'error',
      'no-undef': 'off',
      '@typescript-eslint/restrict-template-expressions': 'off',
      '@typescript-eslint/no-base-to-string': 'off',
      'import/no-unresolved': 'off',
    },
  },
  {
    // These files are outside tsconfig.json. Keep syntax-only checks active.
    files: ['bench/**/*.ts', 'libheif-bundle.d.ts'],
    extends: [tseslint.configs.disableTypeChecked],
    rules: {
      ...Object.fromEntries(Object.entries(obsidianmd.rules)
        .filter(([, rule]) => rule.meta.docs?.requiresTypeChecking)
        .map(([name]) => [`obsidianmd/${name}`, 'off'])),
      'no-implied-eval': 'error',
    },
  },
  // The review validates these separately.
  { files: ['manifest.json'], rules: { 'obsidianmd/validate-manifest': 'off' } },
  { files: ['LICENSE', 'LICENSE.md', 'LICENSE.txt'], rules: { 'obsidianmd/validate-license': 'off' } },
  { linterOptions: { reportUnusedDisableDirectives: 'off', reportUnusedInlineConfigs: 'off' } },
]);

import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_DISPLAY_LANGUAGE,
  DISPLAY_LANGUAGE_ENDONYMS,
  DISPLAY_LANGUAGE_OPTIONS,
  formatCalendarMonth,
  formatJournalDate,
  getCalendarGridOffset,
  getCalendarWeekdays,
  getDisplayLanguage,
  LOCALE_TAGS,
  moodLabel,
  normalizeDisplayLanguageSetting,
  STRINGS,
  SUPPORTED_DISPLAY_LANGUAGES,
  t,
} from '../src/i18n';

describe('display language', () => {
  it('migrates weatherLanguage and localizes dates and mood labels', () => {
    expect(getDisplayLanguage({ weatherLanguage: 'zh' })).toBe('zh');
    expect(getDisplayLanguage({ weatherLanguage: 'en' })).toBe('en');
    expect(t({ displayLanguage: 'zh' }, 'searchJournal')).toBe('搜索日记');
    expect(t({ displayLanguage: 'en' }, 'searchJournal')).toBe('Search journal');
    expect(moodLabel({ displayLanguage: 'zh' }, 2)).toBe('很好');
    expect(formatJournalDate('2026-07-18', { displayLanguage: 'zh' })).toContain('7月18日');
    expect(formatCalendarMonth(2026, 8, { displayLanguage: 'zh' })).toBe('2026年8月');
    expect(formatCalendarMonth(2026, 8, { displayLanguage: 'en' })).toBe('August 2026');
    expect(getCalendarWeekdays({ displayLanguage: 'zh' })).toEqual(['日', '一', '二', '三', '四', '五', '六']);
    expect(getCalendarWeekdays({ displayLanguage: 'en' })).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
    expect(getCalendarWeekdays({ displayLanguage: 'en', weekStart: 'monday' })).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(getCalendarWeekdays({ displayLanguage: 'zh', weekStart: 'sunday' })).toEqual(['日', '一', '二', '三', '四', '五', '六']);
    expect(getCalendarGridOffset(2026, 7, { weekStart: 'sunday' })).toBe(6);
    expect(getCalendarGridOffset(2026, 7, { weekStart: 'monday' })).toBe(5);
    expect(['zh', 'en']).toContain(getDisplayLanguage({ displayLanguage: 'system' }));
  });

  it('localizes Dayline view menu titles', () => {
    expect(t({ displayLanguage: 'zh' }, 'calendarTitle')).toBe('日历');
    expect(t({ displayLanguage: 'en' }, 'calendarTitle')).toBe('Calendar');
    expect(t({ displayLanguage: 'zh' }, 'timelineTitle')).toBe('日记时间线');
    expect(t({ displayLanguage: 'en' }, 'timelineTitle')).toBe('Journal timeline');
    expect(t({ displayLanguage: 'zh' }, 'untitledJournalTitle')).toBe('标题');
    expect(t({ displayLanguage: 'en' }, 'untitledJournalTitle')).toBe('Title');
  });

  it('localizes asynchronous failure notices', () => {
    expect(t({ displayLanguage: 'zh' }, 'openNoteFailed', { error: '文件不存在' }))
      .toBe('打开笔记失败：文件不存在');
    expect(t({ displayLanguage: 'en' }, 'settingsSaveFailed', { error: 'permission denied' }))
      .toBe('Failed to save settings: permission denied');
  });
});

describe('journal date formatting', () => {
  it('keeps the weekday on the note date after the host timezone changes', () => {
    const original = process.env.TZ;
    try {
      // A formatter cached under one zone keeps that zone. A journal date is a
      // calendar day, so it must not depend on the host at all.
      process.env.TZ = 'Asia/Shanghai';
      const first = formatJournalDate('2026-12-13', { displayLanguage: 'en' });
      process.env.TZ = 'America/New_York';
      const second = formatJournalDate('2026-12-13', { displayLanguage: 'en' });
      expect(second).toBe(first);
      // 2026-12-13 is a Sunday.
      expect(second).toContain('Sun');
    } finally {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    }
  });
});

describe('nine-language display support', () => {
  it('ships nine languages behind the system option', () => {
    expect(SUPPORTED_DISPLAY_LANGUAGES).toEqual(['en', 'zh', 'zh-tw', 'ja', 'ko', 'fr', 'de', 'es', 'ru']);
    expect(DISPLAY_LANGUAGE_OPTIONS).toEqual(['system', ...SUPPORTED_DISPLAY_LANGUAGES]);
    expect(new Set(DISPLAY_LANGUAGE_OPTIONS).size).toBe(DISPLAY_LANGUAGE_OPTIONS.length);
    expect(Object.keys(DISPLAY_LANGUAGE_ENDONYMS).sort()).toEqual([...SUPPORTED_DISPLAY_LANGUAGES].sort());
    expect(DEFAULT_DISPLAY_LANGUAGE).toBe('en');
  });

  it('resolves every supported language and normalizes persisted settings', () => {
    for (const language of SUPPORTED_DISPLAY_LANGUAGES) {
      expect(getDisplayLanguage({ displayLanguage: language }), language).toBe(language);
      expect(LOCALE_TAGS[language], language).toBeTruthy();
      expect(normalizeDisplayLanguageSetting({ displayLanguage: language }), language).toBe(language);
    }
    expect(LOCALE_TAGS['zh-tw']).toBe('zh-TW');
    expect(LOCALE_TAGS.ja).toBe('ja-JP');
    expect(normalizeDisplayLanguageSetting({ displayLanguage: 'system' })).toBe('system');
    expect(normalizeDisplayLanguageSetting({ weatherLanguage: 'zh' })).toBe('zh');
    expect(normalizeDisplayLanguageSetting({ weatherLanguage: 'en' })).toBe('en');
    expect(normalizeDisplayLanguageSetting({ displayLanguage: 'klingon', weatherLanguage: 'en' })).toBe('en');
    expect(normalizeDisplayLanguageSetting({ displayLanguage: 'klingon' })).toBe('zh');
    expect(normalizeDisplayLanguageSetting({})).toBe('zh');
    expect(normalizeDisplayLanguageSetting()).toBe('zh');
  });

  it('resolves the system language, including traditional Chinese locales', () => {
    vi.stubGlobal('navigator', { language: 'zh-Hant-HK' });
    expect(getDisplayLanguage({ displayLanguage: 'system' })).toBe('zh-tw');
    vi.stubGlobal('navigator', { language: 'ja-JP' });
    expect(getDisplayLanguage({ displayLanguage: 'system' })).toBe('ja');
    vi.stubGlobal('navigator', { language: 'ru' });
    expect(getDisplayLanguage({ displayLanguage: 'system' })).toBe('ru');
    vi.stubGlobal('navigator', { language: 'pt-BR' });
    expect(getDisplayLanguage({ displayLanguage: 'system' })).toBe('en');
    vi.unstubAllGlobals();
  });

  it('formats calendar and journal dates with the language locale tag', () => {
    expect(formatCalendarMonth(2026, 8, { displayLanguage: 'ja' })).toBe('2026年8月');
    expect(formatCalendarMonth(2026, 8, { displayLanguage: 'zh-tw' })).toBe('2026年8月');
    expect(formatCalendarMonth(2026, 8, { displayLanguage: 'ko' })).toBe('2026년 8월');
    expect(formatCalendarMonth(2026, 8, { displayLanguage: 'de' })).toBe('August 2026');
    expect(formatCalendarMonth(2026, 8, { displayLanguage: 'ru' })).not.toBe(formatCalendarMonth(2026, 8, { displayLanguage: 'en' }));
    expect(formatJournalDate('2026-07-18', { displayLanguage: 'zh' })).toBe('7月18日 周六');
    expect(formatJournalDate('2026-07-18', { displayLanguage: 'zh-tw' })).toBe('7月18日 週六');
    expect(formatJournalDate('2026-07-18', { displayLanguage: 'ja' })).toBe('7月18日(土)');
    expect(getCalendarWeekdays({ displayLanguage: 'ja' })).toEqual(['日', '月', '火', '水', '木', '金', '土']);
    expect(getCalendarWeekdays({ displayLanguage: 'zh-tw' })).toEqual(['日', '一', '二', '三', '四', '五', '六']);
    expect(getCalendarWeekdays({ displayLanguage: 'ko' })).toEqual(['일', '월', '화', '수', '목', '금', '토']);
  });

  it('localizes the timeline load-more label in every script', () => {
    expect(t({ displayLanguage: 'zh' }, 'showMoreEntries', { count: 50 })).toBe('再显示 50 条');
    expect(t({ displayLanguage: 'zh-tw' }, 'showMoreEntries', { count: 50 })).toBe('再顯示 50 條');
    expect(t({ displayLanguage: 'en' }, 'showMoreEntries', { count: 50 })).toBe('Show 50 more');
    expect(t({ displayLanguage: 'ja' }, 'showMoreEntries', { count: 50 })).toBe('残り 50 件を表示');
    expect(t({ displayLanguage: 'ko' }, 'showMoreEntries', { count: 50 })).toBe('50개 더 보기');
    expect(t({ displayLanguage: 'de' }, 'showMoreEntries', { count: 50 })).toBe('50 weitere Einträge anzeigen');
    expect(t({ displayLanguage: 'fr' }, 'showMoreEntries', { count: 50 })).toBe('Afficher 50 entrées de plus');
    expect(t({ displayLanguage: 'es' }, 'showMoreEntries', { count: 50 })).toBe('Mostrar 50 entradas más');
    expect(t({ displayLanguage: 'ru' }, 'showMoreEntries', { count: 50 })).toBe('Показать ещё 50');
  });

  it('provides the strings the notices, commands, and accessible labels ask for', () => {
    const keys = [
      'calendarLeafCreateFailed',
      'calendarViewRequired',
      'coordinateMustBeNumeric',
      'copyDiagnosticsCommand',
      'daylineViewGroupLabel',
      'diagnosticsCopied',
      'diagnosticsCopyFailed',
      'latitudeOutOfRange',
      'locateButton',
      'locateDenied',
      'locateError',
      'locateTimedOut',
      'locateUnavailable',
      'locating',
      'locationUpdated',
      'locationUpdatedNameCleared',
      'longitudeOutOfRange',
      'moodMetadataPathFailed',
      'moodMetadataPathMustBeJson',
      'moodMetadataReadOnly',
      'moodMetadataRenameFailed',
      'moodMoveToOrphanFailed',
      'moodSaveTimeout',
      's_exifPersist',
      's_exifPersistDesc',
      'sourceDailyMismatch',
      'timezonePlaceholder',
      'unknownError',
      'useCurrentLocation',
      'useCurrentLocationDesc',
      'weatherIconAlt',
    ];
    for (const key of keys) {
      for (const language of SUPPORTED_DISPLAY_LANGUAGES) {
        const value = t({ displayLanguage: language }, key);
        expect(value, `${language}/${key}`).not.toBe(key);
        expect(value.length, `${language}/${key}`).toBeGreaterThan(0);
      }
    }
    expect(t({ displayLanguage: 'ja' }, 'copyDiagnosticsCommand')).toBe('Dayline モバイル診断情報をコピー');
    expect(t({ displayLanguage: 'ru' }, 'unknownError')).toBe('неизвестная ошибка');
    expect(t({ displayLanguage: 'de' }, 'weatherIconAlt')).toBe('Wetter');
    expect(t({ displayLanguage: 'de' }, 'timezonePlaceholder')).toBe('auto oder Asia/Shanghai');
    expect(t({ displayLanguage: 'zh' }, 'moodMetadataRenameFailed', { error: '磁盘只读' }))
      .toBe('重命名心情元数据失败：磁盘只读');
    expect(t({ displayLanguage: 'fr' }, 'moodMoveToOrphanFailed', { error: 'EACCES' }))
      .toBe("Impossible de déplacer l'humeur supprimée vers la liste de récupération : EACCES");
  });
});

describe('nine-language key parity and count plurals', () => {
  /** Placeholder names in a string, order-insensitive: languages may reorder them. */
  function placeholders(text: string): string[] {
    return Array.from(text.matchAll(/\{(\w+)\}/g), (match) => match[1]).sort();
  }

  it('keeps one identical key set and English-compatible placeholders in every language', () => {
    const englishKeys = Object.keys(STRINGS.en).sort();
    // 304 shipped keys plus the 13 manual-weather readings added by this build:
    // title, description, temperature label, time label, invalid hint, saved and
    // cleared notices, clear action, badge, edit action, recorded-at tooltip,
    // the command name, and the record button. The settings support block adds
    // the remaining 18: its section label, the two rows, the drawer copy, the
    // toggle pair, and the update check with its four result notices. The last
    // two are the mood question for a past date and the restore-backup confirm.
    // The collapsed Advanced section adds its label and description, and the
    // reminder hour dropdown made the window.prompt text obsolete (-1). The
    // month figure became a written-day count: `thisMonth` gave way to a label
    // plus a one/other pair each for the folded line and the card (+4).
    // The first-run onboarding tour adds the last 28: nine step titles and
    // bodies, the empty-library folder step, the weather-off variant, the four
    // navigation labels, the replay command and its settings row.
    // Following core Daily Notes adds seven source labels and error messages.
    // Independent daily-note settings also provide a live path preview.
    // Following shows the core configuration under its own heading.
    // Gallery, memory, journal actions and navigation add 26 labels.
    // Year in review adds five labels and three navigation actions.
    // Quick filter strip adds its date label, per-dimension clear action,
    // and selected-count summary (+3); legacy full-form keys (-2) and clearSearch (+1).
    // Release notes add 13 labels for settings, the modal, sponsorship and the command.
    expect(englishKeys).toHaveLength(453);
    expect(englishKeys).not.toContain('reminderHourPrompt');
    expect(englishKeys).not.toContain('thisMonth');

    for (const language of SUPPORTED_DISPLAY_LANGUAGES) {
      expect(Object.keys(STRINGS[language]).sort(), language).toEqual(englishKeys);
      for (const key of englishKeys) {
        const value = STRINGS[language][key];
        expect(value.length, `${language}/${key}`).toBeGreaterThan(0);
        expect(placeholders(value), `${language}/${key}`).toEqual(placeholders(STRINGS.en[key]));
      }
    }
  });

  it('keeps the coordinate example numeric and the locate label short', () => {
    for (const language of SUPPORTED_DISPLAY_LANGUAGES) {
      // `39.9042` is a literal example with a decimal point, not a localized
      // number: a comma separator would contradict the -90/-180 range hints.
      expect(STRINGS[language].coordinateMustBeNumeric, language).toContain('39.9042');
      // The label is rendered inside a settings button, so it stays one word.
      const label = STRINGS[language].locateButton;
      expect(label.trim(), language).toBe(label);
      expect(label, language).not.toContain(' ');
      expect(label.length, language).toBeLessThanOrEqual(12);
    }
  });

  it('replaces every occurrence of a placeholder, not only the first', () => {
    // No shipped string repeats a placeholder, so the probe injects the repeat
    // through the values: `{date}` expands to `{entries}`, which then occurs
    // twice in the template. `String.replace` left the second one behind.
    expect(t({ displayLanguage: 'en' }, 'calendarEntriesOnDate', { date: '{entries}', entries: '3 entries' }))
      .toBe('3 entries: 3 entries');
  });

  it('picks the CLDR plural form of the calendar entry count', () => {
    expect(t({ displayLanguage: 'en' }, 'calendarEntryCount', { count: 1 })).toBe('1 entry');
    expect(t({ displayLanguage: 'en' }, 'calendarEntryCount', { count: 3 })).toBe('3 entries');
    expect(t({ displayLanguage: 'zh' }, 'calendarEntryCount', { count: 2 })).toBe('2 条日记');
    expect(t({ displayLanguage: 'de' }, 'calendarEntryCount', { count: 1 })).toBe('1 Journaleintrag');
    expect(t({ displayLanguage: 'de' }, 'calendarEntryCount', { count: 4 })).toBe('4 Journaleinträge');
    // Russian is the language the one-vs-other split got wrong: "2 записей".
    expect(t({ displayLanguage: 'ru' }, 'calendarEntryCount', { count: 1 })).toBe('1 запись');
    expect(t({ displayLanguage: 'ru' }, 'calendarEntryCount', { count: 2 })).toBe('2 записи');
    expect(t({ displayLanguage: 'ru' }, 'calendarEntryCount', { count: 5 })).toBe('5 записей');
    expect(t({ displayLanguage: 'ru' }, 'calendarEntryCount', { count: 21 })).toBe('21 запись');
    expect(t({ displayLanguage: 'ru' }, 'calendarEntryCount', { count: 100 })).toBe('100 записей');
    // The existing call site still passes the explicit singular key for one entry.
    expect(t({ displayLanguage: 'ru' }, 'calendarEntryCountOne', { count: 1 })).toBe('1 запись');
  });

  it('builds years 0-99 without the Date.UTC 1900 offset', () => {
    expect(formatCalendarMonth(5, 8, { displayLanguage: 'en' })).toBe('August 5');
    expect(formatCalendarMonth(5, 8, { displayLanguage: 'zh' })).toBe('5年8月');
    // 0005-01-01 was a Saturday; Date.UTC(5, 0, 1) silently built 1905-01-01,
    // a Sunday, so the header and the grid disagreed.
    expect(getCalendarGridOffset(5, 0, { weekStart: 'sunday' })).toBe(6);
    expect(getCalendarGridOffset(5, 0, { weekStart: 'monday' })).toBe(5);
    // 0099-12-01 was a Tuesday; the buggy construction produced Wednesday.
    expect(getCalendarGridOffset(99, 11, { weekStart: 'sunday' })).toBe(2);
    expect(getCalendarGridOffset(99, 11, { weekStart: 'monday' })).toBe(1);
  });
});

import type { JournalEntry } from './types';

export const CALENDAR_MOOD_MARKERS = ['dot', 'bar'] as const;
export type CalendarMoodMarker = (typeof CALENDAR_MOOD_MARKERS)[number];

export interface CalendarDisplaySettings {
  showCalendarMood?: boolean;
  /**
   * `string & {}` keeps autocomplete for the literals while still accepting a
   * persisted value written by an older build. A bare `| string` would widen the
   * union to plain `string` and make `CalendarMoodMarker` decorative.
   */
  calendarMoodMarker?: CalendarMoodMarker | (string & {});
  /** Day One-style marker: journaled dates without a photo fill their cell. */
  showCalendarWrittenMarker?: boolean;
  showCalendarWeatherCard?: boolean;
  showCalendarWeatherBadge?: boolean;
  showCalendarWeatherLocation?: boolean;
  /** Legacy combined weather visibility setting. */
  showCalendarWeather?: boolean;
}

/**
 * Calendar cells use date, ordering, media, weather, and mood score, but not
 * journal prose or search text. Avoid rebuilding the full month for the latter.
 */
export function calendarEntryAffectsDisplay(previous?: JournalEntry, entry?: JournalEntry): boolean {
  if (!previous || !entry) return previous !== entry;

  // Field-by-field instead of two `JSON.stringify` projections: this runs once
  // per changed journal file, and a sync burst serializes every media array and
  // weather object in the vault twice over.
  if (previous.path !== entry.path
    || previous.date !== entry.date
    || previous.sourceId !== entry.sourceId
    || previous.sourceType !== entry.sourceType
    || previous.createdAt !== entry.createdAt
    || previous.favorite !== entry.favorite
    || previous.cover !== entry.cover
    || previous.mood?.score !== entry.mood?.score) return true;

  // `JSON.stringify` compared media by value, so a re-indexed entry whose
  // attachments are unchanged must still read as unchanged.
  const previousMedia = previous.media || [];
  const media = entry.media || [];
  if (previousMedia.length !== media.length) return true;
  for (let index = 0; index < media.length; index++) {
    const left = previousMedia[index];
    const right = media[index];
    if (left.normalizedLink !== right.normalizedLink
      || left.link !== right.link
      || left.sourcePath !== right.sourcePath
      || left.kind !== right.kind
      || left.extension !== right.extension
      || left.external !== right.external) return true;
  }

  // The weather object is a handful of scalar fields plus the occasional nested
  // value, so serializing just this field costs about the same as the previous
  // whole-projection stringify while staying exactly as strict. A hand-rolled
  // field walk was not: `null` versus `0`, or an absent key versus an undefined
  // one, both have to read as a change.
  return JSON.stringify(previous.weather) !== JSON.stringify(entry.weather);
}

/** Keep the media name available to keyboard users without creating a hover label. */
export function calendarMediaAccessibilityLabel(dateStr: string, mediaLabel: string, focused: boolean): string | null {
  return focused ? `${dateStr} ${mediaLabel}` : null;
}

/** Missing fields remain visible so older plugin data keeps its current UI. */
export function shouldShowCalendarMood(settings: CalendarDisplaySettings = {}): boolean {
  return settings.showCalendarMood !== false;
}

/** Written days default to the Day One-style accent fill; opt out per settings. */
export function shouldShowCalendarWrittenMarker(settings: CalendarDisplaySettings = {}): boolean {
  return settings.showCalendarWrittenMarker !== false;
}

/** Older settings without this field keep the corner color-dot marker. */
export function calendarMoodMarker(settings: CalendarDisplaySettings = {}): CalendarMoodMarker {
  return settings.calendarMoodMarker === 'bar' ? 'bar' : 'dot';
}

export function calendarMoodMarkerClass(settings: CalendarDisplaySettings = {}): string {
  return `cal-mood-marker-${calendarMoodMarker(settings)}`;
}

export function shouldShowCalendarMoodStyle(settings: CalendarDisplaySettings = {}): boolean {
  return shouldShowCalendarMood(settings);
}

export function shouldShowCalendarWeather(settings: CalendarDisplaySettings = {}): boolean {
  return shouldShowCalendarWeatherCard(settings) || shouldShowCalendarWeatherBadge(settings);
}

export function shouldShowCalendarWeatherCard(settings: CalendarDisplaySettings = {}): boolean {
  return settings.showCalendarWeatherCard ?? settings.showCalendarWeather !== false;
}

export function shouldShowCalendarWeatherBadge(settings: CalendarDisplaySettings = {}): boolean {
  return settings.showCalendarWeatherBadge ?? settings.showCalendarWeather !== false;
}

/** Location is opt-in so existing settings do not add a second weather-card line. */
export function shouldShowCalendarWeatherLocation(settings: CalendarDisplaySettings = {}): boolean {
  return settings.showCalendarWeatherLocation === true;
}

/** The header "today" jump is only useful when the visible month is not this month. */
export function isCurrentCalendarMonth(displayMonth: Date | null | undefined, todayStr: string | null | undefined): boolean {
  if (!displayMonth || !todayStr) return false;
  const [year, month] = String(todayStr).split('-').map(Number);
  if (!year || !month) return false;
  return displayMonth.getFullYear() === year && displayMonth.getMonth() === month - 1;
}

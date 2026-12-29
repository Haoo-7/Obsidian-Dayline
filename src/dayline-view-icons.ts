import { PLUGIN_ID } from './plugin-identity';

export const CALENDAR_ICON = `${PLUGIN_ID}-calendar`;
export const TIMELINE_ICON = `${PLUGIN_ID}-timeline`;

// Obsidian wraps custom icons in a 100 × 100 SVG. Both views mark a day with a ring.
const outline = 'fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"';

export const DAYLINE_VIEW_ICONS = {
  [CALENDAR_ICON]: `
    <g ${outline}>
      <path d="M49 88H25a13 13 0 0 1-13-13V30a13 13 0 0 1 13-13h50a13 13 0 0 1 13 13v19"/>
      <path d="M33 8v17M67 8v17M12 42h76"/>
      <circle cx="75" cy="75" r="14"/>
    </g>`,
  [TIMELINE_ICON]: `
    <g ${outline}>
      <path d="M21 17v21m0 24v21M46 17h32M46 50h42M46 83h25"/>
      <circle cx="21" cy="17" r="4"/>
      <circle cx="21" cy="50" r="12"/>
      <circle cx="21" cy="83" r="4"/>
    </g>`,
} as const;

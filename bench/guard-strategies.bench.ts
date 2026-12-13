import { bench, describe } from 'vitest';
import { buildVault } from './vault';

const files = buildVault({ notes: 200 });
const bodies = files.map((f) => f.content);

const DATAVIEW_LINES = /^\s*(?:dataviewjs?|dv\.|INPUT\[|VIEW\[|BUTTON\[).*$/gim;
const GUARD_I = /dataview|dv\.|input\[|view\[|button\[/i;
const GUARD_I_COMBINED = /dataview|dv\.|input\[|view\[|button\[|meta bind|tasks?|habits?|tips?|relevant project|daily note|journal entry|freewrite|q[1-4]/i;
const NEEDS_COLLAPSE = /[^\S ]|\s\s|^\s|\s$/;
const WHITESPACE_RUN = /\s+/g;

describe('case-insensitive guard strategies (200 bodies)', () => {
  bench('toLowerCase + 5 includes', () => { for (const b of bodies) { const f = b.toLowerCase(); ['dataview', 'dv.', 'input[', 'view[', 'button['].some((n) => f.includes(n)); } });
  bench('/i regex test (dataview group)', () => { for (const b of bodies) GUARD_I.test(b); });
  bench('/i regex test (all groups)', () => { for (const b of bodies) GUARD_I_COMBINED.test(b); });
  bench('unguarded DATAVIEW_LINES replace', () => { for (const b of bodies) b.replace(DATAVIEW_LINES, ' '); });
});

describe('paragraph collapse strategies (200 bodies)', () => {
  const split = bodies.map((b) => b.split(/\n\s*\n/));
  bench('unguarded collapse', () => { for (const ps of split) for (const p of ps) p.replace(WHITESPACE_RUN, ' ').trim(); });
  bench('guarded collapse', () => { for (const ps of split) for (const p of ps) NEEDS_COLLAPSE.test(p) ? p.replace(WHITESPACE_RUN, ' ').trim() : p; });
});

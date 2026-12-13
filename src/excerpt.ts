const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;
const FENCED_BLOCK = /^\s*(```|~~~)[\s\S]*?^\s*\1\s*$/gm;
const GENERIC_TITLES = new Set(['daily note', 'daily', 'journal entry', 'entry', 'untitled', 'freewrite']);

const HTML_COMMENT = /<!--[\s\S]*?-->/g;
const OBSIDIAN_COMMENT = /%%[\s\S]*?%%/g;
const DATAVIEW_DIV = /<div[^>]*class=["'][^"']*(?:dataview|metadata|callout)[^"']*["'][^>]*>[\s\S]*?<\/div>/gi;
const DATAVIEW_LINES = /^\s*(?:dataviewjs?|dv\.|INPUT\[|VIEW\[|BUTTON\[).*$/gim;
const CHECKBOX_LINES = /^\s*[-*+]\s+\[[ xX]\].*$/gm;
const HORIZONTAL_RULE = /^\s*(?:[-*_]\s*){3,}$/gm;
const DATE_HEADING = /^\s*#{0,6}\s*[<❮].*\d{4}-\d{2}-\d{2}.*[>❯].*$/gm;
const QUARTER_HEADING = /^\s*#{1,6}\s*.*\b\d{4}\s*\/\s*Q[1-4]\b.*$/gim;
const META_HEADING = /^\s*#{1,6}\s*(?:dataview|meta\s*bind|tasks?|habits?|tips?|relevant\s+project)\b.*$/gim;
const TAG_LINE = /^\s*(?:#[-\w\\]+\s*){2,}$/gm;
const GENERIC_HEADING = /^\s*#{1,6}\s*(?:daily note|journal entry|freewrite)\s*$/gim;
// Each case-insensitive line rule requires at least one of these literals.
// Between this check and the last rule we only replace matches with spaces,
// so an absent literal cannot appear as a side effect of an earlier pass.
const SPECIAL_LINE = /dataview|dv\.|input\[|view\[|button\[|q[1-4]|meta|task|habit|tip|relevant|daily|journal|freewrite/i;
const WIKI_EMBED = /!\[\[[^\]]*\]\]/g;
const MARKDOWN_EMBED = /!\[[^\]]*\]\([^)]*\)/g;
const MARKDOWN_LINK = /\[([^\]]+)\]\([^)]*\)/g;
const WIKI_LINK = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;
const INLINE_CODE = /`[^`]*`/g;
const HEADING_MARK = /^\s*#{1,6}\s+/gm;
const LIST_MARK = /^\s*[-*+]\s+/gm;
const QUOTE_MARK = /^\s*>\s?/gm;
const CALLOUT_MARK = /^\s*\[![^\]]+\][-+]?\s*/gim;
const HTML_TAG = /<[^>]+>/g;
const EMPHASIS_MARK = /[*_~]+/g;
const BARE_URL = /^\s*https?:\/\/\S+\s*$/gm;

const FREEWRITE_SECTION = /(?:^|\n)#{1,6}\s*[^\n]*\bfreewrite\b[^\n]*(?:\n|$)([\s\S]*?)(?=\n#{1,6}\s+|$)/i;
const PARAGRAPH_BREAK = /\n\s*\n/;
const WHITESPACE_RUN = /\s+/g;
const ISO_DATE_PARAGRAPH = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Whether any of `needles` occurs in `text`.
 *
 * The cleaner below runs ~25 sequential whole-document replacements. Most of
 * them cannot match in a typical journal note, but each still costs a full
 * multiline regex scan, while a literal `indexOf` is close to free. Every
 * replacement whose pattern requires a case-sensitive literal is therefore
 * gated on that literal. Several case-insensitive passes share one scan.
 */
function has(text: string, ...needles: string[]): boolean {
  for (const needle of needles) {
    if (text.includes(needle)) return true;
  }
  return false;
}

/**
 * A paragraph needs whitespace collapsing unless it holds nothing but single
 * spaces between non-space characters — which is the common shape once the
 * blank-line split has run. The test avoids allocating a rewritten paragraph.
 */
const NEEDS_COLLAPSE = /[^\S ]|\s\s|^\s|\s$/;

function stripFrontmatter(content: string): string {
  return content.replace(FRONTMATTER, '');
}

function freewriteSection(content: string): string {
  const match = FREEWRITE_SECTION.exec(content);
  return match ? match[1] : content;
}

function cleanMarkdown(content: string): string {
  // The frontmatter pattern is anchored at the start of the document.
  let text = content.startsWith('---') ? stripFrontmatter(content) : content;
  if (has(text, '```', '~~~')) text = text.replace(FENCED_BLOCK, ' ');
  text = freewriteSection(text);
  if (has(text, '<!--')) text = text.replace(HTML_COMMENT, ' ');
  if (has(text, '%%')) text = text.replace(OBSIDIAN_COMMENT, ' ');
  if (has(text, '<')) text = text.replace(DATAVIEW_DIV, ' ');
  const special = SPECIAL_LINE.test(text);
  if (special) text = text.replace(DATAVIEW_LINES, ' ');
  if (has(text, '[ ]', '[x]', '[X]')) text = text.replace(CHECKBOX_LINES, ' ');
  text = text.replace(HORIZONTAL_RULE, ' ');
  if (has(text, '<', '❮')) text = text.replace(DATE_HEADING, ' ');
  if (special) {
    text = text.replace(QUARTER_HEADING, ' ');
    text = text.replace(META_HEADING, ' ');
  }
  if (/#[-\w\\]/.test(text)) text = text.replace(TAG_LINE, ' ');
  if (special) text = text.replace(GENERIC_HEADING, ' ');
  if (has(text, '![[')) text = text.replace(WIKI_EMBED, ' ');
  if (has(text, '![')) text = text.replace(MARKDOWN_EMBED, ' ');
  if (has(text, '](')) text = text.replace(MARKDOWN_LINK, '$1');
  if (has(text, '[[')) text = text.replace(WIKI_LINK, (_match, target, label) => label || target);
  if (has(text, '`')) text = text.replace(INLINE_CODE, ' ');
  if (has(text, '#')) text = text.replace(HEADING_MARK, '');
  if (has(text, '-', '*', '+')) text = text.replace(LIST_MARK, '');
  if (has(text, '>')) text = text.replace(QUOTE_MARK, '');
  if (has(text, '[!')) text = text.replace(CALLOUT_MARK, ' ');
  if (has(text, '<')) text = text.replace(HTML_TAG, ' ');
  if (has(text, '*', '_', '~')) text = text.replace(EMPHASIS_MARK, '');
  if (has(text, 'http')) text = text.replace(BARE_URL, ' ');

  const paragraphs: string[] = [];
  for (const paragraph of text.split(PARAGRAPH_BREAK)) {
    const collapsed = NEEDS_COLLAPSE.test(paragraph)
      ? paragraph.replace(WHITESPACE_RUN, ' ').trim()
      : paragraph;
    if (collapsed && !ISO_DATE_PARAGRAPH.test(collapsed)) paragraphs.push(collapsed);
  }
  return paragraphs.join(' ').trim();
}

export function extractExcerpt(content: string, maxLength = 160): string | null {
  const text = cleanMarkdown(content);
  if (!text) return null;
  // Slice by code point so a truncation never splits an emoji surrogate pair.
  // Walking the first `maxLength` code points costs at most that many steps,
  // where `Array.from(text)` allocated one array slot per code point of the
  // entire cleaned document.
  if (text.length <= maxLength) return text;
  const length = text.length;
  let units = 0;
  let points = 0;
  while (points < maxLength && units < length) {
    // `codePointAt` already answers the width question correctly: a surrogate
    // pair yields a code point above 0xFFFF, while a lone high surrogate
    // followed by an ordinary character stays one unit. Testing the lead unit
    // alone swallowed the character after an orphan.
    units += text.codePointAt(units)! > 0xFFFF ? 2 : 1;
    points++;
  }
  // The walk stopped on a code-point boundary, so `units` is the offset of the
  // first `maxLength` code points; reaching the end means the whole text fits.
  if (units >= length) return text;
  return `${text.slice(0, units).trimEnd()}...`;
}

export function isGenericJournalTitle(title: string, date?: string): boolean {
  const normalized = title.trim().replace(/\s+/g, ' ').toLowerCase();
  return GENERIC_TITLES.has(normalized) || Boolean(date && normalized === date.toLowerCase());
}

export function renderExcerptTemplate(
  template: string,
  date: string,
  year: number,
  frontmatter: Record<string, unknown>,
  body: string | null,
): string | null {
  const values = new Map<string, string>([
    ['year', String(year)],
    ['date', date],
    ['body', body || ''],
  ]);
  for (const [key, value] of Object.entries(frontmatter)) {
    if (typeof value !== 'string' && typeof value !== 'number') continue;
    values.set(key, String(value));
  }
  // A single callback pass keeps `$&`/`$$` in the body literal and guarantees
  // that placeholders inside the substituted body are never expanded again.
  const result = template.replace(/\{([^{}]*)\}/g, (match, key: string) => {
    const value = values.get(key);
    return value === undefined ? match : value;
  });
  return result.trim() || null;
}

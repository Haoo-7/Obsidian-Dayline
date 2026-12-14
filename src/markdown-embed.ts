import { normalizeMediaLink } from './media-links';

type Container = { kind: 'quote' } | { kind: 'list'; contentIndent: number };
interface EmbedReference {
  link: string;
  original: string;
  position?: { start: { offset: number } };
}

/** Index stays in the original line. The content margin may fall partway
 * through a tab, so keep it separate from the next non-whitespace column. */
class LineCursor {
  index = 0;
  private column = 0;
  private margin = 0;

  constructor(readonly line: string) {
    this.skipSpace();
  }

  get indent(): number { return this.column - this.margin; }
  get blank(): boolean { return this.index === this.line.length; }

  private skipSpace(): void {
    while (this.line[this.index] === ' ' || this.line[this.index] === '\t') {
      this.column += this.line[this.index++] === '\t' ? 4 - this.column % 4 : 1;
    }
  }

  private quote(): boolean {
    if (this.indent > 3 || this.line[this.index] !== '>') return false;
    this.index++;
    this.column++;
    this.margin = this.column;
    this.skipSpace();
    if (this.indent > 0) this.margin++;
    return true;
  }

  continues(container: Container): boolean {
    if (container.kind === 'quote') return this.quote();
    if (!this.blank && this.indent < container.contentIndent) return false;
    this.margin += container.contentIndent;
    return true;
  }

  openContainer(): Container | undefined {
    if (this.indent > 3 || this.blank) return;
    if (this.quote()) return { kind: 'quote' };
    const marker = /^(?:[-+*]|\d{1,9}[.)])(?=[ \t]|$)/.exec(this.line.slice(this.index));
    if (!marker) return;
    this.index += marker[0].length;
    this.column += marker[0].length;
    const end = this.column;
    this.skipSpace();
    // Five or more columns leave the excess as content indentation.
    const padding = this.blank || this.column - end > 4 ? 1 : this.column - end;
    const contentIndent = end + padding - this.margin;
    this.margin += contentIndent;
    return { kind: 'list', contentIndent };
  }
}

class MarkdownBlocks {
  private readonly containers: Container[] = [];
  private fence = '';
  private paragraph = false;
  private ticks = '';
  private comment = '';

  private endParagraph(): void {
    this.paragraph = false;
    this.ticks = '';
  }

  /** Yield only unescaped image starts outside code and comments. */
  *imageStarts(line: string): Generator<number> {
    const cursor = new LineCursor(line);
    const unmatched = this.containers.findIndex(container => !cursor.continues(container));
    if (unmatched >= 0) {
      // A fence belongs to the exact stack that opened it. Discard it
      // before opening a sibling, even when the depth stays the same.
      this.containers.length = unmatched;
      this.fence = '';
      this.endParagraph();
    }
    if (this.fence) {
      const end = cursor.indent <= 3 && /^(`+|~+)[ \t]*$/.exec(line.slice(cursor.index));
      if (end && end[1].startsWith(this.fence)) this.fence = '';
      return;
    }
    if (!this.comment) {
      for (let container = cursor.openContainer(); container; container = cursor.openContainer()) {
        this.containers.push(container);
        this.endParagraph();
      }
    }
    if (cursor.blank) {
      this.endParagraph();
      return;
    }
    const text = line.slice(cursor.index);
    const startsInComment = Boolean(this.comment);
    if (!startsInComment) {
      if (cursor.indent >= 4 && !this.paragraph) return;
      const opening = cursor.indent <= 3 && /^(`{3,}(?!`)(?=[^`]*$)|~{3,})/.exec(text);
      if (opening) {
        this.fence = opening[1];
        this.endParagraph();
        return;
      }
    }

    // Delimiters in a comment are literal, as are comment markers in code.
    // Comments can span blank lines, inline code cannot.
    for (const token of text.matchAll(/`+|<!--|-->|%%|!\[/g)) {
      const marker = token[0];
      if (this.comment) {
        if (marker === this.comment) this.comment = '';
        continue;
      }
      if (this.ticks) {
        if (marker === this.ticks) this.ticks = '';
        continue;
      }
      let preceding = token.index;
      while (preceding > 0 && text[preceding - 1] === '\\') preceding--;
      if ((token.index - preceding) % 2) continue;
      if (marker === '![') yield cursor.index + token.index;
      else if (marker === '<!--') this.comment = '-->';
      else if (marker === '%%') this.comment = '%%';
      else if (marker.startsWith('`')) this.ticks = marker;
    }
    const blockLine = startsInComment || /^(?:#{1,6}(?:[ \t]|$)|(?:=+|-+)[ \t]*$|<!--|%%)/.test(text);
    this.paragraph = !this.comment && !blockLine;
  }
}

/** Positions from the cache are candidates. Confirm them against the freshly
 * read body, keeping the original UTF-16 offsets, line endings and empty lines. */
export function hasLivePhotoEmbed(content: string, start: number, embeds: readonly EmbedReference[] | undefined, link: string): boolean {
  const positioned = new Map<number, string>();
  const unpositioned = new Set<string>();
  for (const embed of embeds ?? []) {
    if (!embed.original || normalizeMediaLink(embed.link) !== link) continue;
    const offset = embed.position?.start.offset;
    if (offset === undefined) unpositioned.add(embed.original);
    else positioned.set(offset, embed.original);
  }
  if (!positioned.size && !unpositioned.size) return false;

  const blocks = new MarkdownBlocks();
  const lines = /([^\r\n]*)(?:\r\n?|\n|$)/g;
  lines.lastIndex = start;
  for (const row of content.matchAll(lines)) {
    for (const index of blocks.imageStarts(row[1])) {
      const offset = row.index + index;
      const expected = positioned.get(offset);
      if (expected && content.startsWith(expected, offset)) return true;
      for (const original of unpositioned) if (content.startsWith(original, offset)) return true;
    }
  }
  return false;
}

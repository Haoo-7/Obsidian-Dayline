import { describe, expect, it } from 'vitest';
import { hasLivePhotoEmbed } from '../src/markdown-embed';

const image = '![[coast.jpg|240]]';
const link = 'coast.jpg';
const header = '---\r\ntitle: 🌊\r\n---\r\n';

function visible(body: string, positioned = true): boolean {
  const content = header + body;
  const offset = content.indexOf(image);
  const position = positioned ? { start: { offset } } : undefined;
  return hasLivePhotoEmbed(content, header.length, [{ link, original: image, position }], link);
}

describe('live image offsets within Markdown containers', () => {
  it.each([
    ['child list after an ordinary paragraph', '- list\n    - '],
    ['child list after a blank line', '- list\n\n    + '],
    ['list between two quotes', '> - > item\n>   > '],
    ['ordered list around a quoted child', '12) > * item\r\n    >   '],
    ['ordered marker with nine digits', '123456789. item\n\n           '],
    ['tab after marker', '-\titem\r\n\r\n\t'],
    ['tab after quote and list', '>\t-\titem\n>\t\t'],
    ['partially consumed tab on a child marker', '- item\n\n\t- '],
    ['four columns of marker padding', '-    '],
    ['list paragraph continuation', '- word\n      '],
    ['ordinary paragraph continuation', 'paragraph\n    '],
    ['marker-looking code inside a closed quote fence', '> ~~~md\n> - ~~~\n> ~~~~\n> '],
    ['list with longer closing fence', '- item\r\n\r\n    ```md\r\n  ~~~\r\n    ````\t\r\n  '],
    ['outer list ends before quote', '- > ~~~\n> '],
    ['nested list ends before same-depth sibling', '> - ~~~\n> - '],
    ['inner quote ends with parent still active', '- > ~~~\n  '],
    ['root after a quoted fence', '> ```\n'],
    ['new sibling after an empty item', '-\n- '],
    ['blank paragraph clears a dangling backtick', 'Price `100\r\n \t\r\n'],
    ['blank list line clears a dangling backtick', '- `price\n\n  '],
    ['HTML syntax inside code', '`<!--` '],
    ['Obsidian syntax inside code', '``%% `` '],
    ['backticks inside comments', '<!-- ` --> %% ` %% '],
    ['comment closes across empty lines', '<!--\r\n\r\n--> '],
    ['ordinary escaped backslash', '\\\\'],
    ['Unicode and tab in text', '海边 🐋\t'],
  ])('accepts %s', (_label, prefix) => {
    expect(visible(prefix + image)).toBe(true);
  });

  it.each([
    ['root code', '    '],
    ['relative code after a paragraph break', '- word\n\n      '],
    ['relative code within a quote', '>     '],
    ['five columns of marker padding', '-     '],
    ['tab after three spaces', '   \t'],
    ['tab spanning a list margin', '- word\n\n\t  '],
    ['nested quoted list code', '> 1. post\n>\n>        '],
    ['two tabs in list marker padding', '-\t\t'],
    ['ten digits are not an ordered marker', '1234567890. text\n\n            '],
    ['shorter closing marker', '- ~~~~\n  ~~~\n  '],
    ['wrong closing symbol', '> ```\n> ~~~\n> '],
    ['quoted delimiter inside list fence', '- ~~~\n  > ~~~\n  '],
    ['list delimiter inside quote fence', '> ~~~\n> - ~~~\n> '],
    ['indented delimiter inside list fence', '- ~~~\n      ~~~\n  '],
    ['closing marker with trailing text', '- ```\n  ```more\n  '],
    ['sibling opens its own fence', '- ~~~\n- ~~~\n  '],
    ['mixed tab and quote fence', '-\t> ~~~\r\n\t> '],
    ['blank quoted paragraph clears old code', '> Price `100\n>\n> `'],
    ['same paragraph code crosses newline', 'text `price\n'],
    ['inline code after closed comment', '<!-- text --> `'],
    ['comment after closed code', '`text` <!-- '],
    ['line of code cannot close a comment', '%% `\n\n` '],
    ['blank line in HTML comment', '- item\n\n    <!--\n\n  '],
    ['blank line in Obsidian comment', '> %%\r\n>\r\n> '],
    ['escaped embed', '\\'],
    ['code after closing block comment', '<!--\ncomment\n-->\n    '],
  ])('rejects %s with or without a cached position', (_label, prefix) => {
    const body = prefix + image;
    expect(visible(body)).toBe(false);
    expect(visible(body, false)).toBe(false);
  });

  it('requires matching raw UTF-16 offsets and excludes frontmatter and unrelated targets', () => {
    const content = image + '\r\n🌊\t' + image;
    const start = image.length + 2;
    const offset = content.lastIndexOf(image);
    const reference = (at: number) => ({ link, original: image, position: { start: { offset: at } } });
    expect(hasLivePhotoEmbed(content, start, [reference(0), reference(offset - 1)], link)).toBe(false);
    expect(hasLivePhotoEmbed(content, start, [reference(offset)], 'other.jpg')).toBe(false);
    expect(hasLivePhotoEmbed(content, start, [reference(0), reference(offset)], link)).toBe(true);
    expect(hasLivePhotoEmbed(content, start, undefined, link)).toBe(false);
  });
});

/** A character that cannot appear in a filename: reserved, or a C0 control. */
const UNSAFE_FILENAME_CHAR = /[\\/:*?"<>|]/u;

function sanitizeFileName(name: string, extension: string): string {
  const base = Array.from(name.replace(/\.[a-z0-9]+$/iu, ''))
    // C0 controls (U+0000–U+001F) are stripped by code point rather than by a
    // regex range, so the pattern carries no literal control character, which
    // `no-control-regex` rejects at review time. The bound is inclusive of
    // U+001F only, matching the previous `\u0000-\u001f` range exactly.
    .map((char) => (UNSAFE_FILENAME_CHAR.test(char) || char.codePointAt(0)! <= 0x1f ? '-' : char))
    .join('')
    .trim() || 'journal-export';
  return `${base}.${extension}`;
}

export const EXPORT_FOLDER = 'Dayline Exports';

interface ExportApp {
  vault: {
    getAbstractFileByPath?(path: string): unknown;
    createFolder?(path: string): Promise<unknown>;
    create?(path: string, data: string): Promise<unknown>;
    adapter?: { write(path: string, data: string): Promise<void> };
  };
}

/** Save a Dayline export into a vault folder using Obsidian's adapter APIs. */
export async function saveDaylineExport(app: ExportApp, content: string, fileName: string): Promise<string> {
  const extension = fileName.match(/\.(csv|md)$/iu)?.[1].toLowerCase() ?? 'json';
  const safeName = sanitizeFileName(fileName, extension);
  const folder = EXPORT_FOLDER;
  const folderPath = app.vault.getAbstractFileByPath?.(folder);
  if (!folderPath && app.vault.createFolder) {
    try { await app.vault.createFolder(folder); } catch { /* another export may have created it */ }
  }
  let candidate = `${folder}/${safeName}`;
  const exists = (path: string) => Boolean(app.vault.getAbstractFileByPath?.(path));
  let suffix = 2;
  const dot = safeName.lastIndexOf('.');
  for (;;) {
    if (!exists(candidate)) {
      if (app.vault.create) {
        try {
          await app.vault.create(candidate, content);
          return candidate;
        } catch (error) {
          // Another export may have claimed the name while create was pending.
          if (!exists(candidate)) throw error;
        }
      } else if (app.vault.adapter?.write) {
        await app.vault.adapter.write(candidate, content);
        return candidate;
      } else {
        throw new Error('Obsidian vault write API is unavailable');
      }
    }
    candidate = `${folder}/${safeName.slice(0, dot)}-${suffix++}${safeName.slice(dot)}`;
  }
}

import { classifyMediaLink, createMediaAttachment, IMAGE_EXTENSIONS as IMAGE_TYPES, normalizeMediaLink } from './media-links';
import type { PreviewCacheLike } from './preview-cache';

export const IMAGE_EXTENSIONS = IMAGE_TYPES;
export const HEIC_EXTENSIONS = ['heic', 'heif'];

const IMAGE_EXTENSION_SET: ReadonlySet<string> = new Set(IMAGE_TYPES);
const HEIC_EXTENSION_SET: ReadonlySet<string> = new Set(HEIC_EXTENSIONS);

function isExternalLink(normalized: string): boolean {
  // `startsWith` on a lowercased copy allocated a string per link; the scheme is
  // short enough to compare in place.
  const head = normalized.slice(0, 8).toLowerCase();
  return head === 'https://' || head.startsWith('http://');
}

/**
 * Every HEIC/HEIF image a journal entry references: its media attachments plus
 * the frontmatter `cover` link, which the index stores separately from `media`.
 * Deduplicated by source note + link so the desktop pre-warm converts each
 * source file once.
 */
export function collectHeicAttachments(
  entries: Array<{ media?: any[]; cover?: string; path?: string }> | null | undefined,
): any[] {
  const collected: any[] = [];
  const seen = new Set<string>();
  const push = (attachment: any) => {
    if (!attachment || attachment.external || attachment.kind !== 'image') return;
    if (!HEIC_EXTENSIONS.includes(String(attachment.extension || '').toLowerCase())) return;
    const key = `${attachment.sourcePath}\u0000${attachment.normalizedLink}`;
    if (seen.has(key)) return;
    seen.add(key);
    collected.push(attachment);
  };
  for (const entry of entries || []) {
    for (const attachment of entry?.media || []) push(attachment);
    if (entry?.cover) push(createMediaAttachment(entry.cover, entry.path || ''));
  }
  return collected;
}

export interface ThumbnailResult {
  url: string;
  path: string;
  index: number;
}

export class ThumbnailService {
  private readonly app: any;
  private readonly heicCache: any;
  private readonly heicThumbStore: any;
  private readonly previewCache: PreviewCacheLike | null;

  constructor(app: any, heicCache: any, heicThumbStore?: any, previewCache?: PreviewCacheLike | null) {
    this.app = app;
    this.heicCache = heicCache;
    this.heicThumbStore = heicThumbStore || null;
    this.previewCache = previewCache || null;
  }

  isImageFile(file: any): boolean {
    return Boolean(file?.extension && IMAGE_EXTENSION_SET.has(String(file.extension).toLowerCase()));
  }

  isImageLink(link: string): boolean {
    return classifyMediaLink(link).kind === 'image';
  }

  resolve(link: string, sourcePath: string): any {
    return this.resolveNormalized(normalizeMediaLink(link), sourcePath);
  }

  /** `resolve` for a link the caller already normalized. */
  resolveNormalized(normalized: string, sourcePath: string): any {
    if (isExternalLink(normalized)) return null;
    const file = this.app.metadataCache.getFirstLinkpathDest(normalized, sourcePath);
    return this.isImageFile(file) ? file : null;
  }

  async load(link: string, sourcePath: string, index = 0): Promise<ThumbnailResult | null> {
    const normalized = normalizeMediaLink(link);
    if (isExternalLink(normalized)) {
      return this.isImageLink(normalized) ? { url: normalized, path: normalized, index } : null;
    }
    const file = this.resolveNormalized(normalized, sourcePath);
    if (!file) return null;
    try {
      // A cached preview (including the JPEG a desktop converted for a HEIC)
      // saves decoding the original just to paint a small thumbnail.
      const preview = await this.previewCache?.read?.(file);
      if (preview?.url) return { url: preview.url, path: file.path, index };
      const ext = String(file.extension).toLowerCase();
      let url = null;
      if (HEIC_EXTENSION_SET.has(ext)) {
        url = (await this.heicCache?.getThumbnail(file))?.dataUrl || null;
        // Mobile never decodes: fall back to the JPEG the desktop wrote into
        // the shared cache, when it has synced.
        if (!url) url = (await this.heicThumbStore?.read?.(file))?.url || null;
      } else {
        url = this.app.vault.getResourcePath(file);
      }
      return url ? { url, path: file.path, index } : null;
    } catch {
      return null;
    }
  }

  /**
   * Try links in order. The first one that resolves to an image file is the only
   * one worth any IO, so resolution (a synchronous metadata lookup) runs for
   * every link first and the store read happens once.
   */
  async loadFirst(links: string[], sourcePath: string): Promise<ThumbnailResult | null> {
    for (let index = 0; index < links.length; index++) {
      const result = await this.load(links[index], sourcePath, index);
      if (result) return result;
    }
    return null;
  }
}

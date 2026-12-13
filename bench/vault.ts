/**
 * Synthetic vault generator for the performance benchmarks.
 *
 * The shape mirrors a real Dayline vault: one Markdown note per day inside a
 * daily folder, a frontmatter block, a handful of embedded photos, and a body
 * long enough that excerpting and search-text building are non-trivial.
 */

export interface BenchFile {
  path: string;
  name: string;
  basename: string;
  extension: string;
  stat: { mtime: number; ctime: number; size: number };
  frontmatter: Record<string, unknown>;
  content: string;
  embeds: { link: string }[];
  tags: { tag: string }[];
  headings: { heading: string; level: number }[];
}

const WORDS = [
  'morning', 'coffee', 'walk', 'river', 'sunset', 'rain', 'meeting', 'reading',
  'garden', 'friends', 'dinner', 'music', 'project', 'idea', 'tired', 'happy',
  'mountain', 'city', 'train', 'window', 'letter', 'photo', 'memory', 'quiet',
];

function lorem(rand: () => number, words: number): string {
  const parts: string[] = [];
  for (let i = 0; i < words; i++) parts.push(WORDS[Math.floor(rand() * WORDS.length)]);
  return parts.join(' ');
}

/** Deterministic PRNG so every benchmark run sees the same vault. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface VaultOptions {
  /** Number of journal notes. */
  notes?: number;
  /** Embedded photos per note. */
  photosPerNote?: number;
  /** Body length in words. */
  bodyWords?: number;
  folder?: string;
  seed?: number;
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

function dateAt(index: number): { y: number; m: number; d: number; iso: string } {
  // One note per calendar day, walking back from the end of December 2026, so
  // every path is unique and the newest month is full. Scaling the day step
  // with the note count instead produced duplicate paths, which made a
  // "10,000 note" vault index only the distinct dates it happened to land on.
  const start = Date.UTC(2026, 11, 31);
  const at = new Date(start - index * 86400000);
  const y = at.getUTCFullYear();
  const m = at.getUTCMonth() + 1;
  const d = at.getUTCDate();
  return { y, m, d, iso: `${y}-${pad(m)}-${pad(d)}` };
}

export function buildVault(options: VaultOptions = {}): BenchFile[] {
  const notes = options.notes ?? 2000;
  const photosPerNote = options.photosPerNote ?? 4;
  const bodyWords = options.bodyWords ?? 220;
  const folder = options.folder ?? 'Calendar/Daily';
  const rand = mulberry32(options.seed ?? 20261212);

  const files: BenchFile[] = [];
  for (let i = 0; i < notes; i++) {
    const { iso } = dateAt(i);
    const name = `${iso}.md`;
    const path = `${folder}/${name}`;
    const embeds: { link: string }[] = [];
    for (let p = 0; p < photosPerNote; p++) {
      embeds.push({ link: `Attachments/${iso} ${pad(p)}.jpg` });
    }
    const frontmatter: Record<string, unknown> = {
      date: iso,
      title: `Day ${iso}`,
      tags: ['journal', rand() > 0.5 ? 'travel' : 'home'],
      location: { name: WORDS[Math.floor(rand() * WORDS.length)], latitude: 31.2 + rand(), longitude: 121.4 + rand() },
      weather: { summary: 'clear', temperature: 18 + Math.floor(rand() * 15) },
      mood: Math.floor(rand() * 5) - 2,
      activity: lorem(rand, 6),
      media: embeds.map((embed) => embed.link),
      favorite: rand() > 0.8,
    };
    const body = [
      `# ${iso}`,
      '',
      `![[${embeds[0].link}]]`,
      '',
      lorem(rand, bodyWords),
      '',
      `## Notes`,
      '',
      lorem(rand, Math.floor(bodyWords / 2)),
    ].join('\n');

    files.push({
      path,
      name,
      basename: name.replace(/\.md$/i, ''),
      extension: 'md',
      stat: { mtime: 1764547200000 + i * 1000, ctime: 1764547200000 + i * 1000, size: body.length },
      frontmatter,
      content: `---\ndate: ${iso}\n---\n${body}`,
      embeds,
      tags: (frontmatter.tags as string[]).map(tag => ({ tag: `#${tag}` })),
      headings: [{ heading: iso, level: 1 }, { heading: 'Notes', level: 2 }],
    });
  }
  return files;
}

/** A minimal Obsidian `app` shaped like the one the journal index consumes. */
export function makeBenchApp(files: BenchFile[]) {
  const byPath = new Map(files.map((file) => [file.path, file]));
  return {
    vault: {
      getMarkdownFiles: () => files,
      getAbstractFileByPath: (path: string) => byPath.get(path),
      cachedRead: async (file: BenchFile) => file.content,
    },
    metadataCache: {
      initialized: true,
      on: () => ({}),
      offref: () => undefined,
      getFileCache: (file: BenchFile) => ({
        frontmatter: file.frontmatter,
        embeds: file.embeds,
        tags: file.tags,
        headings: file.headings,
      }),
    },
    workspace: { onLayoutReady: (cb: () => void) => cb() },
  };
}

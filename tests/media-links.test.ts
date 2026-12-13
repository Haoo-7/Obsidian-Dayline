import { describe, expect, it } from 'vitest';
import {
  classifyMediaLink,
  dedupeMediaLinks,
  mediaAttachmentsFromLinks,
  normalizeMediaLink,
} from '../src/media-links';

describe('media link normalization', () => {
  it('mixes bare paths and escaped targets across more than one ring of cache misses', () => {
    for (let i = 0; i <= 8192; i++) {
      const path = 'Photos/旅行 ' + i + '|raw.jpg';
      expect(normalizeMediaLink('  ' + path + '  ')).toBe(path);
      expect(normalizeMediaLink('![[Photos/旅行%20' + i + '.jpg|80]]')).toBe('Photos/旅行 ' + i + '.jpg');
    }
    expect(normalizeMediaLink('![[Photos/旅行%200.jpg|80]]')).toBe('Photos/旅行 0.jpg');
    expect(normalizeMediaLink('! cover.jpg')).toBe('cover.jpg');
    expect(normalizeMediaLink('[[unfinished|alias')).toBe('[[unfinished');
    expect(normalizeMediaLink('bad%2.jpg')).toBe('bad%2.jpg');
  });

  it('normalizes wikilink aliases and sizing hints', () => {
    expect(normalizeMediaLink('![[Photos/IMG%209011.MOV|640]]')).toBe('Photos/IMG 9011.MOV');
    expect(normalizeMediaLink('[[cover.jpg|cover]]')).toBe('cover.jpg');
  });

  it('classifies all supported media families and remote images', () => {
    expect(classifyMediaLink('movie.MOV')).toMatchObject({ kind: 'video', extension: 'mov' });
    expect(classifyMediaLink('voice.oga')).toMatchObject({ kind: 'audio', extension: 'oga' });
    expect(classifyMediaLink('https://cdn.example.test/photo.webp?width=800')).toMatchObject({ kind: 'image', extension: 'webp' });
    expect(classifyMediaLink('document.pdf').kind).toBe('unknown');
  });

  it('stays correct once the normalization cache wraps past its capacity', () => {
    const links = Array.from({ length: 9000 }, (_, index) => `Photos/img-${index}.jpg`);
    const first = links.map((link) => classifyMediaLink(link));
    expect(first.every((item) => item.kind === 'image' && item.extension === 'jpg')).toBe(true);
    // A second pass over the same order mostly misses the cache; the answers
    // must not change, and the map must not grow past its limit.
    const second = links.map((link) => classifyMediaLink(link));
    expect(second).toEqual(first);
    expect(links.slice(0, 50).map((link) => normalizeMediaLink(link)))
      .toEqual(links.slice(0, 50).map((link) => link));
  });

  it('does not read a media extension out of an external host name', () => {
    // The scheme's own slashes must not be mistaken for the start of a path, or
    // `example.mov` becomes a filename and the link classifies as a video.
    expect(classifyMediaLink('https://example.mov?x=1')).toMatchObject({ kind: 'unknown' });
    expect(classifyMediaLink('https://example.mov')).toMatchObject({ kind: 'unknown' });
    expect(classifyMediaLink('http://cdn.example.test')).toMatchObject({ kind: 'unknown' });
    expect(classifyMediaLink('https://example.mov/clip.mp4')).toMatchObject({ kind: 'video', extension: 'mp4' });
    expect(classifyMediaLink('https://example.com:8080/a.jpg')).toMatchObject({ kind: 'image', extension: 'jpg' });
  });

  it('preserves encoded remote URLs and case-sensitive internal paths', () => {
    const remote = 'https://cdn.example.test/Photo%2FOne.JPG?sig=A%2BB';
    expect(normalizeMediaLink(remote)).toBe(remote);
    expect(mediaAttachmentsFromLinks(['Photos/One.JPG', 'Photos/one.jpg'], 'note.md')).toHaveLength(2);
  });

  it('keeps external URLs distinct when only path casing differs', () => {
    const urls = [
      'https://cdn.example.test/Photo.JPG',
      'https://cdn.example.test/photo.jpg',
    ];
    expect(mediaAttachmentsFromLinks(urls, 'note.md').map((item) => item.normalizedLink)).toEqual(urls);
    expect(dedupeMediaLinks(urls)).toEqual(urls);
  });

  it('preserves正文 order while de-duplicating aliases', () => {
    const links = dedupeMediaLinks([
      'photo.jpg',
      '![[photo.jpg|thumb]]',
      'video.mp4',
      'voice.mp3',
    ]);
    expect(links).toEqual(['photo.jpg', 'video.mp4', 'voice.mp3']);
    expect(mediaAttachmentsFromLinks(links, 'Calendar/Daily/2026-08-06.md').map((item) => item.kind))
      .toEqual(['image', 'video', 'audio']);
  });
});

import { describe, expect, it, vi } from 'vitest';
import {
  AUDIO_ARTWORK_MAX_BYTES,
  MEDIA_CACHE_LIMIT,
  MediaService,
  formatMediaMetadataForDisplay,
  scaleVideoCoverDimensions,
} from '../src/media-service';
import { createMediaAttachment } from '../src/media-links';

// media-service now schedules its timeout through `window` for popout
// compatibility; the Node test environment has no window global.
const timerHost = globalThis as unknown as { window?: typeof globalThis };
timerHost.window ??= globalThis;

describe('media service', () => {
  it('allows remote images as covers but never fetches remote video metadata', async () => {
    let inputs = 0;
    const service = new MediaService({}, undefined, { inputFactory: () => { inputs++; return {}; } });
    const image = createMediaAttachment('https://cdn.example.test/photo.jpg', 'note.md')!;
    const video = createMediaAttachment('https://cdn.example.test/movie.mov', 'note.md')!;
    await expect(service.loadCover(image)).resolves.toMatchObject({ url: image.normalizedLink });
    await expect(service.getMetadata(video)).resolves.toBeNull();
    expect(inputs).toBe(0);
  });

  it('skips heavy parsing and cover extraction when capabilities disable it', async () => {
    let inputs = 0;
    const file = { path: 'Media/movie.mov', extension: 'mov' };
    const service = new MediaService({
      metadataCache: { getFirstLinkpathDest: () => file },
      vault: { getResourcePath: () => 'resource://movie' },
    }, undefined, {
      inputFactory: () => { inputs += 1; return {}; },
      capabilities: { routes: {
        mediaMetadata: 'disabled', mediaCover: 'disabled', heic: 'disabled', audioArtwork: 'disabled', attachment: 'disabled',
      } },
    } as any);
    const video = createMediaAttachment('movie.mov', 'note.md')!;
    await expect(service.getMetadata(video)).resolves.toBeNull();
    await expect(service.loadCover(video)).resolves.toBeNull();
    expect(inputs).toBe(0);
  });

  it('keeps ordinary image covers available when mobile disables heavy media covers', async () => {
    const file = { path: 'Photos/photo.jpg', extension: 'jpg' };
    const service = new MediaService({
      metadataCache: { getFirstLinkpathDest: () => file },
      vault: { getResourcePath: () => 'resource://photo' },
    }, undefined, {
      capabilities: { routes: {
        mediaMetadata: 'fallback', mediaCover: 'disabled', heic: 'disabled', audioArtwork: 'disabled', attachment: 'full',
      } },
    } as any);
    const image = createMediaAttachment('photo.jpg', 'Calendar/Daily/2026-08-06.md')!;
    await expect(service.loadCover(image)).resolves.toMatchObject({ url: 'resource://photo' });
  });

  it('uses embedded audio artwork and exposes normalized tags', async () => {
    const file = { path: 'voice.mp3', extension: 'mp3' };
    const track = {
      getDurationFromMetadata: async () => 12,
      getCodec: async () => 'mp3',
      getBitrate: async () => 128_000,
      getSampleRate: async () => 48_000,
      getNumberOfChannels: async () => 2,
    };
    const app = {
      metadataCache: { getFirstLinkpathDest: () => file },
      vault: { getResourcePath: () => 'resource://voice' },
    };
    const input = {
      getMetadataTags: async () => ({
        title: 'Voice memo', artist: 'Author', album: 'Notes',
        images: [{ kind: 'coverFront', mimeType: 'image/png', data: new Uint8Array([1, 2, 3]) }],
      }),
      getPrimaryAudioTrack: async () => track,
      dispose: () => undefined,
    };
    const service = new MediaService(app, undefined, { inputFactory: () => input });
    const attachment = createMediaAttachment('voice.mp3', 'Calendar/Daily/2026-08-06.md')!;
    await expect(service.getMetadata(attachment)).resolves.toMatchObject({ kind: 'audio', title: 'Voice memo', duration: 12, channels: 2 });
    await expect(service.loadCover(attachment)).resolves.toMatchObject({ attachment });
    service.dispose();
  });

  it('invalidates caches when either the source note or linked media file changes', async () => {
    const file = { path: 'Photos/movie.mov', extension: 'mov' };
    let inputs = 0;
    const track = {
      getDurationFromMetadata: async () => 4,
      getDisplayWidth: async () => 1920,
      getDisplayHeight: async () => 1080,
      getRotation: async () => 0,
      getCodec: async () => 'h264',
    };
    const app = {
      metadataCache: { getFirstLinkpathDest: () => file },
      vault: { getResourcePath: () => 'resource://movie' },
    };
    const service = new MediaService(app, undefined, {
      inputFactory: () => {
        inputs += 1;
        return {
          getMetadataTags: async () => ({}),
          getPrimaryVideoTrack: async () => track,
          dispose: () => undefined,
        };
      },
    });
    const attachment = createMediaAttachment('Photos/movie.mov', 'Notes/2026-08-06.md')!;
    await service.getMetadata(attachment);
    service.invalidate('Photos/movie.mov');
    await service.getMetadata(attachment);
    service.invalidate('Notes/2026-08-06.md');
    await service.getMetadata(attachment);
    expect(inputs).toBe(3);
  });

  it('invalidates caches by the resolved vault path for relative links and aliases', async () => {
    const file = { path: 'Media/actual.mov', extension: 'mov' };
    let inputs = 0;
    const app = {
      metadataCache: { getFirstLinkpathDest: () => file },
      vault: { getResourcePath: () => 'resource://actual-movie' },
    };
    const track = {
      getDurationFromMetadata: async () => 4,
      getDisplayWidth: async () => 1_920,
      getDisplayHeight: async () => 1_080,
      getRotation: async () => 0,
      getCodec: async () => 'h264',
    };
    const service = new MediaService(app, undefined, {
      inputFactory: () => {
        inputs += 1;
        return {
          getMetadataTags: async () => ({}),
          getPrimaryVideoTrack: async () => track,
          dispose: () => undefined,
        };
      },
    });
    const attachment = createMediaAttachment('relative-alias.mov', 'Notes/2026-08-06.md')!;
    await service.getMetadata(attachment);
    service.invalidate(file.path);
    await service.getMetadata(attachment);
    expect(inputs).toBe(2);
  });

  it('reads QuickTime location, camera, and creation tags from the raw metadata map', async () => {
    const file = { path: 'IMG_9011.mov', extension: 'mov' };
    const app = {
      metadataCache: { getFirstLinkpathDest: () => file },
      vault: { getResourcePath: () => 'resource://movie' },
    };
    const track = {
      getDurationFromMetadata: async () => 33,
      getDisplayWidth: async () => 1_440,
      getDisplayHeight: async () => 1_920,
      getRotation: async () => 90,
      getCodec: async () => 'hevc',
    };
    const input = {
      getMetadataTags: async () => ({
        raw: {
          'com.apple.quicktime.location.ISO6709': '+37.3318-122.0312+000.000/',
          'com.apple.quicktime.make': 'Apple',
          'com.apple.quicktime.model': 'iPhone 13 mini',
          'com.apple.quicktime.software': '26.5.2',
          'com.apple.quicktime.creationdate': '2026-08-05T09:25:46.000Z',
        },
      }),
      getPrimaryVideoTrack: async () => track,
      dispose: () => undefined,
    };
    const service = new MediaService(app, undefined, { inputFactory: () => input });
    const attachment = createMediaAttachment('IMG_9011.mov', 'Calendar/Daily/2026-08-05.md')!;
    await expect(service.getMetadata(attachment)).resolves.toMatchObject({
      kind: 'video',
      make: 'Apple',
      model: 'iPhone 13 mini',
      software: '26.5.2',
      capturedAt: '2026-08-05T09:25:46.000Z',
      latitude: 37.3318,
      longitude: -122.0312,
    });
  });

  it('rejects invalid and oversized audio artwork before creating a cover blob', async () => {
    const file = { path: 'voice.mp3', extension: 'mp3' };
    const app = {
      metadataCache: { getFirstLinkpathDest: () => file },
      vault: { getResourcePath: () => 'resource://voice' },
    };
    const track = {
      getDurationFromMetadata: async () => 1,
      getCodec: async () => 'mp3',
      getBitrate: async () => 1,
      getSampleRate: async () => 1,
      getNumberOfChannels: async () => 1,
    };
    const makeService = (image: any) => new MediaService(app, undefined, {
      inputFactory: () => ({
        getMetadataTags: async () => ({ images: [image] }),
        getPrimaryAudioTrack: async () => track,
        dispose: () => undefined,
      }),
    });
    const attachment = createMediaAttachment('voice.mp3', 'note.md')!;
    const invalidMetadata = await makeService({ mimeType: 'text/html', data: new Uint8Array([1]) }).getMetadata(attachment);
    expect(invalidMetadata).toMatchObject({ kind: 'audio' });
    expect(invalidMetadata?.artwork).toBeUndefined();
    await expect(makeService({ mimeType: 'image/png', data: new Uint8Array(AUDIO_ARTWORK_MAX_BYTES + 1) }).loadCover(attachment))
      .resolves.toBeNull();
  });

  it('revokes a blob cover that resolves after in-flight invalidation', async () => {
    const file = { path: 'voice.mp3', extension: 'mp3' };
    const app = {
      metadataCache: { getFirstLinkpathDest: () => file },
      vault: { getResourcePath: () => 'resource://voice' },
    };
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const track = {
      getDurationFromMetadata: async () => 1,
      getCodec: async () => 'mp3',
      getBitrate: async () => 1,
      getSampleRate: async () => 1,
      getNumberOfChannels: async () => 1,
    };
    const service = new MediaService(app, undefined, {
      inputFactory: () => ({
        getMetadataTags: async () => {
          await gate;
          return { images: [{ kind: 'coverFront', mimeType: 'image/png', data: new Uint8Array([1, 2, 3]) }] };
        },
        getPrimaryAudioTrack: async () => track,
        dispose: () => undefined,
      }),
    });
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:pending-invalidation');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const attachment = createMediaAttachment('voice.mp3', 'Notes/2026-08-06.md')!;
    try {
      const pending = service.loadCover(attachment);
      service.invalidate(attachment.sourcePath);
      release();
      await expect(pending).resolves.toBeNull();
      expect(createObjectURL).toHaveBeenCalledOnce();
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:pending-invalidation');
    } finally {
      service.dispose();
      vi.restoreAllMocks();
    }
  });

  it('revokes a blob cover that resolves after disposal', async () => {
    const file = { path: 'voice.mp3', extension: 'mp3' };
    const app = {
      metadataCache: { getFirstLinkpathDest: () => file },
      vault: { getResourcePath: () => 'resource://voice' },
    };
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const track = {
      getDurationFromMetadata: async () => 1,
      getCodec: async () => 'mp3',
      getBitrate: async () => 1,
      getSampleRate: async () => 1,
      getNumberOfChannels: async () => 1,
    };
    const service = new MediaService(app, undefined, {
      inputFactory: () => ({
        getMetadataTags: async () => {
          await gate;
          return { images: [{ kind: 'coverFront', mimeType: 'image/png', data: new Uint8Array([4, 5, 6]) }] };
        },
        getPrimaryAudioTrack: async () => track,
        dispose: () => undefined,
      }),
    });
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:pending-disposal');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const attachment = createMediaAttachment('voice.mp3', 'Notes/2026-08-06.md')!;
    try {
      const pending = service.loadCover(attachment);
      service.dispose();
      release();
      await expect(pending).resolves.toBeNull();
      expect(createObjectURL).toHaveBeenCalledOnce();
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:pending-disposal');
    } finally {
      service.dispose();
      vi.restoreAllMocks();
    }
  });

  it('revokes cached blob covers on invalidation and teardown, and parks evicted ones', async () => {
    let objectUrlIndex = 0;
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:cached-${++objectUrlIndex}`);
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const track = {
      getDurationFromMetadata: async () => 1,
      getCodec: async () => 'mp3',
      getBitrate: async () => 1,
      getSampleRate: async () => 1,
      getNumberOfChannels: async () => 1,
    };
    const app = {
      metadataCache: { getFirstLinkpathDest: (link: string) => ({ path: `Media/${link}`, extension: 'mp3' }) },
      vault: { getResourcePath: (file: any) => `resource://${file.path}` },
    };
    const service = new MediaService(app, undefined, {
      inputFactory: () => ({
        getMetadataTags: async () => ({ images: [{ kind: 'coverFront', mimeType: 'image/png', data: new Uint8Array([7]) }] }),
        getPrimaryAudioTrack: async () => track,
        dispose: () => undefined,
      }),
    });
    try {
      const first = createMediaAttachment('first.mp3', 'Notes/2026-08-06.md')!;
      await service.loadCover(first);
      service.invalidate(first.sourcePath);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:cached-1');

      const second = createMediaAttachment('second.mp3', 'Notes/2026-08-06.md')!;
      await service.loadCover(second);
      service.dispose();
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:cached-2');

      const evictionService = new MediaService(app, undefined, {
        inputFactory: () => ({
          getMetadataTags: async () => ({ images: [{ kind: 'coverFront', mimeType: 'image/png', data: new Uint8Array([8]) }] }),
          getPrimaryAudioTrack: async () => track,
          dispose: () => undefined,
        }),
      });
      for (let index = 0; index < 49; index += 1) {
        const attachment = createMediaAttachment(`eviction-${index}.mp3`, 'Notes/2026-08-06.md')!;
        await evictionService.loadCover(attachment);
      }
      // The evicted blob URL may still be displayed, so it is parked, not revoked.
      expect(revokeObjectURL).not.toHaveBeenCalledWith('blob:cached-3');
      evictionService.dispose();
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:cached-3');
      expect(createObjectURL).toHaveBeenCalledTimes(51);
    } finally {
      service.dispose();
      vi.restoreAllMocks();
    }
  });

  it('does not revoke an evicted blob cover while a mounted view may still display it', async () => {
    let objectUrlIndex = 0;
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:parked-${++objectUrlIndex}`);
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const track = {
      getDurationFromMetadata: async () => 1,
      getCodec: async () => 'mp3',
      getBitrate: async () => 1,
      getSampleRate: async () => 1,
      getNumberOfChannels: async () => 1,
    };
    const app = {
      metadataCache: { getFirstLinkpathDest: (link: string) => ({ path: `Media/${link}`, extension: 'mp3' }) },
      vault: { getResourcePath: (file: any) => `resource://${file.path}` },
    };
    const service = new MediaService(app, undefined, {
      inputFactory: () => ({
        getMetadataTags: async () => ({ images: [{ kind: 'coverFront', mimeType: 'image/png', data: new Uint8Array([9]) }] }),
        getPrimaryAudioTrack: async () => track,
        dispose: () => undefined,
      }),
    });
    try {
      for (let index = 0; index < MEDIA_CACHE_LIMIT + 1; index += 1) {
        await service.loadCover(createMediaAttachment(`parked-${index}.mp3`, 'Notes/2026-08-06.md')!);
      }

      expect(revokeObjectURL).not.toHaveBeenCalledWith('blob:parked-1');
      expect(createObjectURL).toHaveBeenCalledTimes(MEDIA_CACHE_LIMIT + 1);

      // Teardown is where the parked cover is finally released.
      service.dispose();
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:parked-1');
    } finally {
      service.dispose();
      vi.restoreAllMocks();
    }
  });

  it('preserves the complete image EXIF camera string in the unified formatter', async () => {
    const file = { path: 'IMG_9011.JPG', extension: 'jpg' };
    const app = {
      metadataCache: { getFirstLinkpathDest: () => file },
      vault: { getResourcePath: () => 'resource://image' },
    };
    const service = new MediaService(app, undefined, {
      imageMetadata: { get: async () => [{ key: 'exif_camera', value: 'Apple iPhone 13 mini' }] },
    });
    const attachment = createMediaAttachment('IMG_9011.JPG', 'Notes/2026-08-06.md')!;
    const metadata = await service.getMetadata(attachment);
    expect(metadata).toMatchObject({ kind: 'image', make: 'Apple', model: 'iPhone 13 mini' });
    expect(formatMediaMetadataForDisplay(metadata)).toContainEqual({ key: 'exif_camera', value: 'Apple iPhone 13 mini' });
  });

  it('preserves complete image EXIF fields for calendar tooltips', async () => {
    const file = { path: 'IMG_9011.JPG', extension: 'jpg' };
    const app = {
      metadataCache: { getFirstLinkpathDest: () => file },
      vault: { getResourcePath: () => 'resource://image' },
    };
    const fields = [
      { key: 'exif_camera', value: 'Apple iPhone 13 mini' },
      { key: 'exif_lens', value: 'iPhone 13 mini back dual wide camera' },
      { key: 'exif_date', value: '2026:08:08 08:53:31' },
      { key: 'exif_aperture', value: 'f/1.6' },
      { key: 'exif_shutter', value: '1/122s' },
      { key: 'exif_iso', value: '100' },
      { key: 'exif_focal', value: '5mm' },
      { key: 'exif_gps', value: '23.5479, 116.3436' },
      { key: 'exif_software', value: '26.5.2' },
    ];
    const service = new MediaService(app, undefined, {
      imageMetadata: { get: async () => fields },
    });
    const attachment = createMediaAttachment('IMG_9011.JPG', 'Calendar/Daily/2026-08-08.md')!;

    const metadata = await service.getMetadata(attachment);

    expect(formatMediaMetadataForDisplay(metadata)).toEqual(fields);
  });

  it('scales only finite, positive video dimensions to the cover edge', () => {
    expect(scaleVideoCoverDimensions(1_920, 1_080)).toEqual({ width: 1_024, height: 576 });
    expect(scaleVideoCoverDimensions(640, 480)).toEqual({ width: 640, height: 480 });
    expect(scaleVideoCoverDimensions(0, 480)).toBeNull();
    expect(scaleVideoCoverDimensions(Number.NaN, 480)).toBeNull();
    expect(scaleVideoCoverDimensions(Number.POSITIVE_INFINITY, 480)).toBeNull();
  });

  it('formats camera and software tags for video tooltips', () => {
    expect(formatMediaMetadataForDisplay({
      kind: 'video', make: 'Apple', model: 'iPhone 13 mini', software: '26.5.2', bitrate: 2_000_000,
    })).toEqual([
      { key: 'media_camera', value: 'Apple iPhone 13 mini' },
      { key: 'media_software', value: '26.5.2' },
      { key: 'media_bitrate', value: '2000 kbps' },
    ]);
  });
});

describe('shared HEIC thumbnail cache reads', () => {
  const mobileRoutes = {
    routes: { mediaMetadata: 'fallback', mediaCover: 'disabled', heic: 'disabled', audioArtwork: 'disabled', attachment: 'full' },
  };

  function makeImageService(file: any, heicCache: any, heicThumbStore: any) {
    return new MediaService({
      metadataCache: { getFirstLinkpathDest: () => file },
      vault: { getResourcePath: () => 'resource://photo' },
    }, heicCache, { capabilities: mobileRoutes as any, heicThumbStore });
  }

  it('serves a stored HEIC thumbnail when the platform has no decoder', async () => {
    const file = { path: 'Photos/IMG_1.heic', extension: 'heic', stat: { mtime: 7, size: 9 } };
    const read = vi.fn(async () => ({ url: 'blob:shared-thumb' }));
    const service = makeImageService(file, undefined, { enabled: true, read });
    const attachment = createMediaAttachment('Photos/IMG_1.heic', 'Calendar/Daily/2026-08-06.md')!;

    await expect(service.loadCover(attachment)).resolves.toMatchObject({ url: 'blob:shared-thumb' });
    // The hit is cached like any other cover, so a redraw does not re-read disk.
    await expect(service.loadCover(attachment)).resolves.toMatchObject({ url: 'blob:shared-thumb' });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('retries a HEIC miss instead of caching it until the thumbnail syncs', async () => {
    const file = { path: 'Photos/IMG_2.heic', extension: 'heic', stat: { mtime: 7, size: 9 } };
    const read = vi.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValue({ url: 'blob:arrived' });
    const service = makeImageService(file, undefined, { enabled: true, read });
    const attachment = createMediaAttachment('Photos/IMG_2.heic', 'Calendar/Daily/2026-08-06.md')!;

    await expect(service.loadCover(attachment)).resolves.toBeNull();
    await expect(service.loadCover(attachment)).resolves.toMatchObject({ url: 'blob:arrived' });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('keeps the desktop conversion path ahead of the shared cache', async () => {
    const file = { path: 'Photos/IMG_3.heic', extension: 'heic', stat: { mtime: 7, size: 9 } };
    const read = vi.fn(async () => ({ url: 'blob:shared-thumb' }));
    const service = new MediaService({
      metadataCache: { getFirstLinkpathDest: () => file },
      vault: { getResourcePath: () => 'resource://photo' },
    }, { getThumbnail: async () => ({ dataUrl: 'data:image/jpeg;base64,converted' }) }, {
      capabilities: { routes: { heic: 'full' } } as any,
      heicThumbStore: { enabled: true, read },
    });
    const attachment = createMediaAttachment('Photos/IMG_3.heic', 'Calendar/Daily/2026-08-06.md')!;

    await expect(service.loadCover(attachment)).resolves.toMatchObject({ url: 'data:image/jpeg;base64,converted' });
    expect(read).not.toHaveBeenCalled();
  });
});

describe('cached image previews', () => {
  function makeService(file: any, previewCache: any, heicCache?: any) {
    return new MediaService({
      metadataCache: { getFirstLinkpathDest: () => file },
      vault: { getResourcePath: () => 'resource://photo' },
    }, heicCache, { previewCache });
  }

  it('paints a stored preview instead of decoding the original photo again', async () => {
    const file = { path: 'Photos/IMG_0001.heic', extension: 'heic', stat: { mtime: 7, size: 9 } };
    const getThumbnail = vi.fn(async () => ({ dataUrl: 'data:image/jpeg;base64,converted' }));
    const previewCache = { read: vi.fn(async () => ({ url: 'blob:preview' })), generate: vi.fn(async () => null) };
    const service = makeService(file, previewCache, { getThumbnail });
    const attachment = createMediaAttachment('Photos/IMG_0001.heic', 'Calendar/Daily/2026-10-08.md')!;

    await expect(service.loadCover(attachment)).resolves.toMatchObject({ url: 'blob:preview' });
    expect(getThumbnail).not.toHaveBeenCalled();
    expect(previewCache.generate).not.toHaveBeenCalled();
  });

  it('converts an ordinary photo once, then serves the converter’s URL', async () => {
    const file = { path: 'Photos/IMG_0002.jpg', extension: 'jpg', stat: { mtime: 7, size: 9 } };
    const generate = vi.fn(async () => ({ url: 'data:image/jpeg;base64,preview', width: 640, height: 480 }));
    const service = makeService(file, { read: async () => null, generate });
    const attachment = createMediaAttachment('Photos/IMG_0002.jpg', 'Calendar/Daily/2026-10-08.md')!;

    await expect(service.loadCover(attachment)).resolves.toMatchObject({ url: 'data:image/jpeg;base64,preview' });
    // The store was already read above, so the generator is told not to read it
    // a second time before decoding the original.
    expect(generate).toHaveBeenCalledWith(file, { skipRead: true });
  });

  it('recovers a link that was unresolved when the key was first built', async () => {
    const file = { path: 'Photos/alias.jpg', extension: 'jpg', stat: { mtime: 7, size: 9 } };
    // Obsidian has not parsed the note yet, so the first resolution misses.
    let resolved: any = null;
    const service = new MediaService({
      metadataCache: { getFirstLinkpathDest: () => resolved },
      vault: { getResourcePath: () => 'resource://photo', getAbstractFileByPath: () => null },
    }, undefined, { previewCache: { read: async () => null, generate: async () => null } });
    const attachment = createMediaAttachment('alias.jpg', 'Calendar/Daily/2026-10-08.md')!;

    await expect(service.loadCover(attachment)).resolves.toBeNull();

    // The metadata cache catches up with no explicit invalidate in between.
    resolved = file;
    await expect(service.loadCover(attachment)).resolves.toMatchObject({ url: 'resource://photo' });
  });

  it('does not keep a vault fallback path once the metadata cache resolves the link', async () => {
    const wrong = { path: 'pic.jpg', extension: 'jpg', stat: { mtime: 1, size: 9 } };
    const right = { path: 'D/pic.jpg', extension: 'jpg', stat: { mtime: 2, size: 9 } };
    let metadataTarget: any = null;
    const service = new MediaService({
      metadataCache: { getFirstLinkpathDest: () => metadataTarget },
      vault: {
        getResourcePath: (file: any) => `resource://${file.path}`,
        getAbstractFileByPath: () => wrong,
      },
    }, undefined, { previewCache: { read: async () => null, generate: async () => null } });
    const attachment = createMediaAttachment('pic.jpg', 'D/Note.md')!;

    await expect(service.loadCover(attachment)).resolves.toMatchObject({ url: 'resource://pic.jpg' });

    // Obsidian finishes parsing and resolves the link to the note-relative file.
    // No explicit invalidation: the fallback answer must not have been kept.
    metadataTarget = right;
    await expect(service.loadCover(attachment)).resolves.toMatchObject({ url: 'resource://D/pic.jpg' });
  });

  it('keeps serving audio artwork after the side cache evicted the bytes', async () => {
    const file = { path: 'Audio/track.mp3', extension: 'mp3', stat: { mtime: 7, size: 9 } };
    const artwork = { data: new Uint8Array([1, 2, 3]), mimeType: 'image/png' };
    let reads = 0;
    const service = new MediaService({
      metadataCache: { getFirstLinkpathDest: () => file },
      vault: { getResourcePath: () => 'resource://audio' },
    }, undefined, {
      previewCache: { read: async () => null, generate: async () => null },
      inputFactory: () => null,
    });
    // Drive enough distinct tracks through to push the first one's artwork out
    // of the small side cache while its metadata record stays cached.
    const attachments = Array.from({ length: 12 }, (_, index) =>
      createMediaAttachment(`Audio/track-${index}.mp3`, 'Calendar/Daily/2026-10-08.md')!);
    (service as any).readMetadata = async () => {
      reads += 1;
      return { kind: 'audio', artwork };
    };

    const first = attachments[0];
    await expect(service.loadCover(first)).resolves.toMatchObject({ url: expect.stringContaining('blob:') });
    for (const attachment of attachments.slice(1)) await service.loadCover(attachment);
    // Drop the finished cover so the next call goes back through metadata; the
    // artwork bytes are gone but the record that says they existed is not.
    (service as any).coverCache.clear();
    await expect(service.loadCover(first)).resolves.toMatchObject({ url: expect.stringContaining('blob:') });
    expect(reads).toBe(13);
  });

  it('falls back to the original when no preview can be produced', async () => {
    const file = { path: 'Photos/IMG_0003.png', extension: 'png', stat: { mtime: 7, size: 9 } };
    const service = makeService(file, { read: async () => null, generate: async () => null });
    const attachment = createMediaAttachment('Photos/IMG_0003.png', 'Calendar/Daily/2026-10-08.md')!;

    await expect(service.loadCover(attachment)).resolves.toMatchObject({ url: 'resource://photo' });
  });

  it('forwards media invalidation to the preview decisions', async () => {
    const invalidate = vi.fn();
    const service = makeService({ path: 'Photos/IMG_0003.png', extension: 'png' }, { read: async () => null, invalidate });

    service.invalidate('Photos/IMG_0003.png');
    expect(invalidate).toHaveBeenCalledWith('Photos/IMG_0003.png');
  });
});

describe('full image routing', () => {
  it('uses the original resource without generating a preview and refuses non-images', async () => {
    const service = new MediaService({
      metadataCache: { getFirstLinkpathDest: () => ({ path: 'a.webp' }) },
      vault: { getResourcePath: () => 'resource://full' },
    });
    await expect(service.loadFullImage(createMediaAttachment('a.webp')!)).resolves.toBe('resource://full');
    await expect(service.loadFullImage(createMediaAttachment('a.mov')!)).resolves.toBeNull();
    const pending = service.loadFullImage(createMediaAttachment('a.webp')!);
    service.dispose();
    await expect(pending).resolves.toBeNull();
    await expect(service.loadFullImage(createMediaAttachment('a.webp')!)).resolves.toBeNull();
  });

  it.each([true, false])('keeps mobile HEIC read-only and uses desktop conversion (mobile=%s)', async isMobile => {
    const getThumbnail = vi.fn(async () => ({ dataUrl: 'converted' }));
    const read = vi.fn(async () => ({ url: 'shared' }));
    const service = new MediaService({ metadataCache: { getFirstLinkpathDest: () => ({ path: 'a.heif' }) } }, { getThumbnail },
      { heicThumbStore: { read }, capabilities: { isMobile, routes: { heic: 'full' } } as any });
    await expect(service.loadFullImage(createMediaAttachment('a.heif')!)).resolves.toBe(isMobile ? 'shared' : 'converted');
    expect(getThumbnail).toHaveBeenCalledTimes(isMobile ? 0 : 1);
    expect(read).toHaveBeenCalledTimes(isMobile ? 1 : 0);
  });
});

it.each([true, false])('drops late full HEIC results on unload (mobile=%s)', async isMobile => {
  const read = vi.fn(async () => ({ url: 'late' }));
  const getThumbnail = vi.fn(async () => ({ dataUrl: 'late' }));
  const service = new MediaService({ metadataCache: { getFirstLinkpathDest: () => ({ path: 'a.heic' }) } },
    { getThumbnail }, { heicThumbStore: { read }, capabilities: { isMobile } as import('../src/platform-capabilities').PlatformCapabilities });
  const pending = service.loadFullImage(createMediaAttachment('a.heic')!);
  service.dispose();
  await expect(pending).resolves.toBeNull();
  expect(read).toHaveBeenCalledTimes(isMobile ? 1 : 0);
});

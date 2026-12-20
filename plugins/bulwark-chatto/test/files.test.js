import { describe, expect, it, vi } from 'vitest';
import { MAX_FILES, createAssets, createFileDrafts, firstLink, fitBox, kindOf, sizeLabel } from '../src/lib/files.js';
import { proxyLoader } from '../src/lib/hls-loader.js';
import { createOutbox, pendingEvents } from '../src/lib/outbox.js';

describe('what a file is', () => {
  it('shows only pictures, videos and sound in place; a drawing that can run is a file', () => {
    expect(['image/png', 'image/JPEG', 'video/mp4', 'audio/ogg', 'application/pdf', 'image/svg+xml', 'text/html', ''].map((contentType) => kindOf({ contentType })))
      .toEqual(['image', 'image', 'video', 'audio', 'pdf', 'file', 'file', 'file']);
  });
  it('says sizes and keeps pictures within their place', () => {
    expect([sizeLabel(12), sizeLabel(2048), sizeLabel(3.4 * 1024 * 1024), sizeLabel(25 * 1024 * 1024)]).toEqual(['12 B', '2 KB', '3.4 MB', '25 MB']);
    expect(fitBox(1440, 900)).toEqual({ width: 360, height: 225 });
    expect([fitBox(100, 100), fitBox(4000, 10), fitBox(0, 0)]).toEqual([{ width: 100, height: 100 }, { width: 360, height: 48 }, { width: 240, height: 180 }]);
  });
});

describe('files waiting to be sent', () => {
  const url = { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() };
  const file = (name, size = 10, type = 'text/plain') => ({ name, size, type });
  const drafts = () => createFileDrafts({ limits: () => ({ maxUploadSize: 100, videoProcessingEnabled: false }), url });
  it('takes what the server accepts and says why not', () => {
    const d = drafts();
    expect(d.add('R', [file('a.png', 10, 'image/png'), file('big', 101), file('v.mp4', 5, 'video/mp4'), file('empty', 0)]))
      .toEqual(['big is bigger than 100 B.', 'v.mp4: videos can’t be sent here.', 'empty is empty.']);
    expect(d.get('R').map((i) => [i.file.name, i.preview])).toEqual([['a.png', 'blob:x']]);
    expect(d.get('other')).toBe(d.get('another'));
  });
  it('holds ten at most, and hands them over with their descriptions', () => {
    const d = drafts();
    expect(d.add('R', Array.from({ length: MAX_FILES + 2 }, (_, n) => file(`f${n}`)))).toEqual(['A message holds at most 10 files.']);
    const [first, second] = d.get('R');
    d.describe('R', first.key, ' the plan ');
    d.remove('R', second.key);
    const taken = d.take('R');
    expect([taken.length, taken[0].description, taken[0].file.name, d.get('R')]).toEqual([9, 'the plan', 'f0', []]);
  });
});

describe('links to preview', () => {
  it('takes the first address, without the punctuation around it, never one in code', () => {
    expect(firstLink('see https://example.org/a_(b), then http://two.test')).toBe('https://example.org/a_(b)');
    expect(firstLink('(https://example.org/x).')).toBe('https://example.org/x');
    expect(firstLink('`https://no.test` and ```\nhttps://no.test\n``` https://yes.test/?q=1!')).toBe('https://yes.test/?q=1');
    expect([firstLink('mailto:a@b.test'), firstLink('https://'), firstLink('')]).toEqual([null, null, null]);
  });
});

describe('reading Chat’s files', () => {
  let made = 0;
  const url = { createObjectURL: () => `blob:${++made}`, revokeObjectURL: vi.fn() };
  const ok = (n = 4) => ({ status: 200, body: new ArrayBuffer(n) });
  const assets = (read, more) => createAssets({ origin: 'https://chat.test', read, url, ...more });

  it('asks only Chat, also for files named by its public address', async () => {
    const read = vi.fn(async () => ok());
    const a = assets(read);
    await expect(a.bytes('https://elsewhere.test/x')).rejects.toThrow();
    await expect(a.bytes('//elsewhere.test/x')).rejects.toThrow();
    await expect(a.bytes('https://elsewhere.test/assets/../api/secrets')).rejects.toThrow();
    await a.bytes('/assets/x?sig=1');
    await a.bytes('https://chat.public.test:8443/assets/files/a?access=2');
    expect(read.mock.calls).toEqual([['https://chat.test/assets/x?sig=1'], ['https://chat.test/assets/files/a?access=2']]);
  });
  it('reads a file once, and again with a new address when the old one ran out', async () => {
    const read = vi.fn(async (u) => (u.includes('old') ? { status: 403 } : ok()));
    const a = assets(read);
    const one = a.hold('f:original', '/old', 'image/png', async () => '/new');
    const two = a.hold('f:original', '/old', 'image/png');
    expect(await one.promise).toBe(await two.promise);
    expect(read).toHaveBeenCalledTimes(2);
    await expect(a.hold('g', '/old').promise).rejects.toThrow('403');
    await a.hold('g', '/fine').promise;                    // a failure isn't kept
  });
  it('lets go of the oldest files nobody shows, past its budget', async () => {
    url.revokeObjectURL.mockClear();
    const a = assets(async () => ok(40), { budget: 50 });
    const first = a.hold('1', '/1'); const shown = a.hold('2', '/2'); const third = a.hold('3', '/3');
    const [address] = await Promise.all([first.promise, shown.promise, third.promise]);
    first.release(); first.release();
    expect(url.revokeObjectURL).not.toHaveBeenCalled();
    third.release();
    expect(url.revokeObjectURL.mock.calls).toEqual([[address]]);
  });
  it('reads a few at a time', async () => {
    let open = 0; let most = 0;
    const a = assets(async () => { most = Math.max(most, ++open); await new Promise((r) => setTimeout(r, 2)); open -= 1; return ok(); }, { parallel: 2 });
    await Promise.all([1, 2, 3, 4, 5].map((n) => a.bytes(`/${n}`)));
    expect(most).toBe(2);
  });
});

describe('a video’s parts through the proxy', () => {
  const run = (read, context, config = {}) => new Promise((resolve) => {
    const loader = new (proxyLoader(read))();
    loader.load(context, config, { onSuccess: (r, stats) => resolve({ r, stats }), onError: (error) => resolve({ error }), onTimeout: () => resolve({ late: true }), onAbort: () => resolve({ aborted: true }) });
    if (config.stop) loader.abort();
  });
  const body = new TextEncoder().encode('#EXTM3U').buffer;
  it('gives playlists as text and parts as bytes', async () => {
    const playlist = await run(async () => body, { url: 'https://chat.test/m.m3u8', responseType: '' });
    expect([playlist.r.data, playlist.r.url, playlist.stats.loaded]).toEqual(['#EXTM3U', 'https://chat.test/m.m3u8', 7]);
    expect((await run(async () => body, { url: 'u', responseType: 'arraybuffer' })).r.data).toBe(body);
  });
  it('reports refusals, slowness and being stopped, once', async () => {
    expect((await run(async () => { throw Object.assign(new Error('HTTP 403'), { status: 403 }); }, { url: 'u' })).error).toEqual({ code: 403, text: 'HTTP 403' });
    expect(await run(() => new Promise(() => {}), { url: 'u' }, { loadPolicy: { maxLoadTimeMs: 5 } })).toEqual({ late: true });
    expect(await run(async () => body, { url: 'u' }, { stop: true })).toEqual({ aborted: true });
  });
});

describe('files on their way', () => {
  it('shows them with how far they are', async () => {
    let tell; let finish;
    const outbox = createOutbox({ prepare: (_, progress) => { tell = progress; return { send: () => new Promise((r) => { finish = r; }) }; } });
    const done = outbox.send({ roomId: 'R', body: '', files: [{ file: { name: 'a.txt', type: 'text/plain', size: 3 }, description: 'd' }] });
    tell(0.5);
    const [event] = pendingEvents(outbox.all(), { roomId: 'R', viewerId: 'U1' });
    expect(event.pending.progress).toBe(0.5);
    expect(event.event.attachments).toEqual([{ id: `${event.id}-0`, filename: 'a.txt', contentType: 'text/plain', size: 3, description: 'd' }]);
    finish({}); await done;
    expect(outbox.all()).toEqual([]);
  });
});

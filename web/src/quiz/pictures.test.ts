import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chacha20, PARALLEL_DOWNLOADS, Pictures, SILENCE_TIMEOUT_MS } from './pictures';

const hex = (data: Uint8Array) => Array.from(data, (byte) => byte.toString(16).padStart(2, '0')).join('');

describe('chacha20', () => {
  it('gives the key streams of RFC 8439, appendix A.1 (test vectors 1 and 2)', () => {
    const data = new Uint8Array(128); // zeros: the result is the key stream itself
    chacha20(new Uint8Array(32), data);
    expect(hex(data.subarray(0, 64))).toBe(
      '76b8e0ada0f13d90405d6ae55386bd28bdd219b8a08ded1aa836efcc8b770dc7' +
        'da41597c5157488d7724e03fb8d84a376a43b8f41518a11cc387b669b2ee6586',
    );
    expect(hex(data.subarray(64))).toBe(
      '9f07e7be5551387a98ba977c732d080dcb0f29a048e3656912c6533e32ee7aed' +
        '29b721769ce64e43d57133b074d839d531ed1f28510afb45ace10a1f4b794d6f',
    );
  });

  it('works for a length that is not a whole block', () => {
    const data = new Uint8Array(70);
    chacha20(new Uint8Array(32), data);
    expect(hex(data.subarray(64))).toBe('9f07e7be5551');
  });
});

describe('downloads', () => {
  // A fake server: every request waits until the test sends something
  interface FakeRequest {
    id: string;
    range: string | undefined;
    aborted: () => boolean;
    reply: (status: number, total: number) => { send: (bytes: number[]) => void; end: () => void; break: () => void };
  }
  let requests: FakeRequest[];
  const running = () => requests.filter((request) => !request.aborted()).map((request) => request.id);
  const flush = () => vi.advanceTimersByTimeAsync(0);

  beforeEach(() => {
    vi.useFakeTimers();
    requests = [];
    vi.stubGlobal('fetch', (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) =>
      new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('aborted')));
        requests.push({
          id: url.replace('api/picture/', ''),
          range: init.headers.Range,
          aborted: () => init.signal.aborted,
          reply: (status, total) => {
            let stream!: ReadableStreamDefaultController<Uint8Array>;
            const body = new ReadableStream<Uint8Array>({ start: (controller) => void (stream = controller) });
            resolve(new Response(body, { status, headers: { 'Content-Length': String(total) } }));
            return {
              send: (bytes) => stream.enqueue(new Uint8Array(bytes)),
              end: () => stream.close(),
              break: () => stream.error(new Error('the connection broke')),
            };
          },
        });
      }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function finish(request: FakeRequest, bytes = [1]) {
    const reply = request.reply(200, bytes.length);
    reply.send(bytes);
    reply.end();
    await flush();
  }

  it('run a few at a time, in the given order', async () => {
    const pictures = new Pictures();
    pictures.want(['a', 'b', 'c', 'd', 'e']);
    expect(running()).toEqual(['a', 'b', 'c']);
    expect(PARALLEL_DOWNLOADS).toBe(3);
    await finish(requests[1]);
    expect(requests.map((request) => request.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(pictures.ready(['b'])).toBe(true);
    expect(pictures.ready(['a', 'b'])).toBe(false);
  });

  it('of other pictures stop while a question waits for its own', async () => {
    const pictures = new Pictures();
    pictures.want(['a', 'b', 'c', 'd']);
    const first = requests[0].reply(200, 4);
    first.send([1, 2]);
    await flush();
    pictures.need(['d']);
    expect(running()).toEqual(['d']);
    await finish(requests[3]);
    // Then the others go on, the first one from the byte where it stopped
    expect(requests.slice(4).map((request) => [request.id, request.range])).toEqual([['a', 'bytes=2-'], ['b', undefined], ['c', undefined]]);
  });

  it('go on after a break, and the picture is whole', async () => {
    const blobs: Blob[] = [];
    URL.createObjectURL = (blob) => 'blob:' + blobs.push(blob as Blob);
    const changes: number[] = [];
    const pictures = new Pictures(() => changes.push(pictures.percent(['a'])));
    pictures.want(['a']);
    const first = requests[0].reply(200, 5);
    first.send([1, 2, 3]);
    await flush();
    first.break();
    await flush();
    expect(pictures.percent(['a'])).toBe(60);
    expect(requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(requests[1].range).toBe('bytes=3-');
    const second = requests[1].reply(206, 2);
    second.send([4, 5]);
    second.end();
    await flush();
    expect(pictures.ready(['a'])).toBe(true);
    expect(changes[changes.length - 1]).toBe(100);

    const key = '00'.repeat(32);
    const expected = new Uint8Array([1, 2, 3, 4, 5]);
    chacha20(new Uint8Array(32), expected);
    expect(pictures.unlock({ '/imgs/a.png': { id: 'a', key } })).toEqual({ '/imgs/a.png': 'blob:1#/imgs/a.png' });
    expect(new Uint8Array(await blobs[0].arrayBuffer())).toEqual(expected);
    expect(pictures.addressOf('/imgs/a.png')).toBe('blob:1#/imgs/a.png');
  });

  it('that bring nothing for a long time are started again', async () => {
    const pictures = new Pictures();
    pictures.want(['a']);
    await vi.advanceTimersByTimeAsync(SILENCE_TIMEOUT_MS + 1000);
    expect(requests).toHaveLength(2);
    expect(running()).toEqual(['a']);
  });

  it('of a picture that the server does not have are not repeated', async () => {
    const pictures = new Pictures();
    pictures.want(['a', 'b']);
    requests[0].reply(404, 0).end();
    await flush();
    await vi.advanceTimersByTimeAsync(60000);
    expect(requests.filter((request) => request.id === 'a')).toHaveLength(1);
    expect(pictures.ready(['a'])).toBe(true);
    const key = '00'.repeat(32);
    expect(pictures.unlock({ '/imgs/a.png': { id: 'a', key }, '/imgs/b.png': { id: 'b', key } })).toEqual({ '/imgs/b.png': null });
  });
});

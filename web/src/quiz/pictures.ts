import { RETRY_DELAYS_MS } from '../shared/api';

// The pictures of the quiz download while the student fills in the form, so they
// show at once during the quiz, also on a slow network. They come encrypted: the
// key comes with the question, so nobody can look at a picture early (see
// internal/server/pictures.go).

// The key of a picture, from the question-start reply.
export interface LockedPicture {
  id: string;
  key: string; // 32 bytes in hex
}

// ChaCha20 (RFC 8439) with a zero nonce, counted from block 0; decrypts in place. The
// page needs its own code: browsers have no crypto.subtle on a plain http address.
export function chacha20(key: Uint8Array, data: Uint8Array): void {
  const start = new Uint32Array(16);
  start.set([0x61707865, 0x3320646e, 0x79622d32, 0x6b206574]); // "expand 32-byte k"
  for (let i = 0; i < 8; i++) {
    start[4 + i] = key[4 * i] | (key[4 * i + 1] << 8) | (key[4 * i + 2] << 16) | (key[4 * i + 3] << 24);
  }
  const x = new Uint32Array(16);
  const mix = (a: number, b: number, c: number, turn: number) => {
    x[a] += x[b];
    const value = x[c] ^ x[a];
    x[c] = (value << turn) | (value >>> (32 - turn));
  };
  const quarter = (a: number, b: number, c: number, d: number) => {
    mix(a, b, d, 16);
    mix(c, d, b, 12);
    mix(a, b, d, 8);
    mix(c, d, b, 7);
  };
  for (let at = 0; at < data.length; at += 64) {
    x.set(start);
    for (let round = 0; round < 10; round++) {
      quarter(0, 4, 8, 12);
      quarter(1, 5, 9, 13);
      quarter(2, 6, 10, 14);
      quarter(3, 7, 11, 15);
      quarter(0, 5, 10, 15);
      quarter(1, 6, 11, 12);
      quarter(2, 7, 8, 13);
      quarter(3, 4, 9, 14);
    }
    const end = Math.min(64, data.length - at);
    for (let i = 0; i < end; i++) {
      const word = i >> 2;
      data[at + i] ^= (x[word] + start[word]) >>> (8 * (i & 3));
    }
    start[12]++;
  }
}

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from(hex.match(/../g) || [], (pair) => parseInt(pair, 16));
}

// How many pictures download at the same time. On a network with a long delay one after
// another takes too long; the browser opens 6 connections, and some must stay free for answers.
export const PARALLEL_DOWNLOADS = 3;
// A download that brings nothing for this long is broken off and goes on in a new request.
export const SILENCE_TIMEOUT_MS = 20000;

interface Download {
  parts: Uint8Array[]; // what came so far; a new request asks only for the rest
  size: number;
  total: number; // 0 until the server says it
  request: AbortController | null; // the running request
  state: 'loading' | 'here' | 'missing'; // missing: the server does not have it
}

export class Pictures {
  private downloads = new Map<string, Download>(); // by id
  private opened = new Map<string, string>(); // path -> address of the unlocked picture
  private order: string[] = []; // the pictures to download, the first one first
  private needed: string[] = []; // the pictures of the question that opens now
  private failures = 0; // one after another
  private pause: ReturnType<typeof setTimeout> | null = null; // after a failure

  // onChange is called when a part of a picture came.
  constructor(private onChange: () => void = () => {}) {}

  // Sets which pictures to download, in this order. Other downloads stop.
  want(ids: string[]) {
    this.order = ids;
    this.needed = [];
    this.next();
  }

  // The question with these pictures opens now: nothing else downloads until they are here.
  need(ids: string[]) {
    this.needed = ids;
    this.next();
  }

  // Whether there is nothing to wait for: every picture is here, or the server does not have it.
  ready(ids: string[]): boolean {
    return ids.every((id) => this.stateOf(id) !== 'loading');
  }

  // How much of these pictures is here, 0-100.
  percent(ids: string[]): number {
    const parts = ids.map((id) => {
      const download = this.downloads.get(id);
      if (!download) return 0;
      return download.state !== 'loading' ? 1 : download.total ? download.size / download.total : 0;
    });
    return ids.length ? Math.floor((100 * parts.reduce((sum, part) => sum + part, 0)) / ids.length) : 100;
  }

  // Unlocks the pictures of a question: path -> address for <img>; null while the picture
  // is still on its way. A picture that the server does not have is left out.
  unlock(pictures: Record<string, LockedPicture>): Record<string, string | null> {
    const addresses: Record<string, string | null> = {};
    Object.entries(pictures).forEach(([path, { id, key }]) => {
      const download = this.downloads.get(id);
      if (!this.opened.has(path) && download && download.state === 'here') {
        const data = new Uint8Array(download.size);
        let at = 0;
        download.parts.forEach((part) => {
          data.set(part, at);
          at += part.length;
        });
        chacha20(bytesOf(key), data);
        // An SVG shows only with its type; for the others the browser looks at the content
        const blob = new Blob([data], { type: /\.svg$/i.test(path) ? 'image/svg+xml' : '' });
        // The path after "#" changes nothing for the browser; it tells people which file it is
        this.opened.set(path, URL.createObjectURL(blob) + '#' + path);
        download.parts = [];
      }
      if (this.opened.has(path)) addresses[path] = this.opened.get(path)!;
      else if (this.stateOf(id) === 'loading') addresses[path] = null;
    });
    return addresses;
  }

  // The address of a picture that was unlocked before.
  addressOf(path: string): string | undefined {
    return this.opened.get(path);
  }

  private stateOf(id: string): Download['state'] {
    const download = this.downloads.get(id);
    return download ? download.state : 'loading';
  }

  // Starts the downloads that should run now, and stops the ones that should not.
  private next() {
    const waiting = (id: string) => this.stateOf(id) === 'loading';
    const needed = this.needed.filter(waiting);
    const wanted = (needed.length ? needed : this.order.filter(waiting)).slice(0, PARALLEL_DOWNLOADS);
    this.downloads.forEach((download, id) => {
      if (download.request && wanted.indexOf(id) === -1) {
        download.request.abort();
        download.request = null;
      }
    });
    if (this.pause) return;
    wanted.forEach((id) => {
      if (!this.downloads.has(id)) this.downloads.set(id, { parts: [], size: 0, total: 0, request: null, state: 'loading' });
      const download = this.downloads.get(id)!;
      if (!download.request) void this.load(id, download);
    });
  }

  private async load(id: string, download: Download) {
    const request = new AbortController();
    download.request = request;
    let silence: ReturnType<typeof setTimeout> | undefined;
    const waitForData = () => {
      clearTimeout(silence);
      silence = setTimeout(() => request.abort(), SILENCE_TIMEOUT_MS);
    };
    try {
      waitForData();
      const response = await fetch('api/picture/' + id, {
        signal: request.signal,
        headers: download.size ? { Range: 'bytes=' + download.size + '-' } : {},
      });
      if (response.status === 404) {
        download.state = 'missing';
      } else {
        if (response.status !== 200 && response.status !== 206) throw new Error('status ' + response.status);
        if (response.status === 200) {
          download.parts = [];
          download.size = 0;
        }
        download.total = download.size + Number(response.headers.get('Content-Length') || 0);
        const reader = response.body!.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (download.request !== request) return; // stopped: another request goes on from here
          if (done) break;
          download.parts.push(value);
          download.size += value.length;
          this.failures = 0;
          waitForData();
          if (download.size !== download.total) this.onChange();
        }
        download.state = 'here';
      }
    } catch (error) {
      if (download.request !== request) return; // stopped by next()
      if (download.total && download.size === download.total) {
        download.state = 'here'; // the connection broke after the last byte
      } else {
        console.log('Failed to download a picture, trying again:', error);
        this.waitAfterFailure();
      }
    } finally {
      clearTimeout(silence);
    }
    download.request = null;
    this.next();
    this.onChange();
  }

  private waitAfterFailure() {
    if (this.pause) return;
    const delay = RETRY_DELAYS_MS[Math.min(this.failures, RETRY_DELAYS_MS.length - 1)];
    this.failures++;
    this.pause = setTimeout(() => {
      this.pause = null;
      this.next();
    }, delay);
  }
}

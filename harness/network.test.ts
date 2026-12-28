import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Link, WeakNetwork, type NetworkSpec } from './network';

// A server that sends as many bytes as the address says: /5000
let server: http.Server;
let networks: WeakNetwork[] = [];

beforeEach(async () => {
  server = http.createServer((request, response) => response.end(Buffer.alloc(Number(request.url!.slice(1)), 7)));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
});

afterEach(async () => {
  for (const network of networks) await network.stop();
  networks = [];
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

async function relay(spec: NetworkSpec, shared: Link | null = null): Promise<string> {
  const network = await WeakNetwork.start(spec, `http://127.0.0.1:${(server.address() as AddressInfo).port}`, shared);
  networks.push(network);
  return network.url;
}

/** Downloads `bytes` over a new connection; gives the seconds it took. */
async function download(url: string, bytes: number): Promise<number> {
  const start = performance.now();
  const body = await new Promise<Buffer>((resolve, reject) => {
    http
      .get(`${url}/${bytes}`, { agent: false }, (response) => {
        const parts: Buffer[] = [];
        response.on('data', (part) => parts.push(part));
        response.on('end', () => resolve(Buffer.concat(parts)));
        response.on('error', reject);
      })
      .on('error', reject);
  });
  expect(body.length).toBe(bytes);
  expect(body.every((byte) => byte === 7)).toBe(true);
  return (performance.now() - start) / 1000;
}

describe('weak network', () => {
  it('a request on a new connection takes two round trips', async () => {
    const seconds = await download(await relay({ latency: 200, down: 100_000 }), 10);
    expect(seconds).toBeGreaterThan(0.38);
    expect(seconds).toBeLessThan(0.8);
  });

  it('the speed is shared by the downloads of a student', async () => {
    const url = await relay({ latency: 2, down: 800 }); // 100 KB a second
    const alone = await download(url, 50_000);
    expect(alone).toBeGreaterThan(0.45);
    expect(alone).toBeLessThan(1);
    const together = Math.max(...(await Promise.all([download(url, 50_000), download(url, 50_000)])));
    expect(together).toBeGreaterThan(0.95);
  });

  it('students behind one access point share its speed', async () => {
    const shared = new Link(800);
    const urls = [await relay({ latency: 2, down: 50_000 }, shared), await relay({ latency: 2, down: 50_000 }, shared)];
    expect(Math.max(...(await Promise.all(urls.map((url) => download(url, 50_000)))))).toBeGreaterThan(0.95);
  });

  it('a break drops the open connections, and later the network works again', async () => {
    const url = await relay({ latency: 2, down: 400, breaks: { every: 0.5, for: 0.3, drop: true } });
    await expect(download(url, 500_000)).rejects.toThrow();
    expect(await download(url, 10)).toBeGreaterThan(0.2); // waits for the end of the break
  });

  it('a cancelled download does not use the network any more', async () => {
    const url = await relay({ latency: 2, down: 800 });
    await new Promise<void>((resolve) => {
      const request = http.get(`${url}/5000000`, { agent: false }, (response) => {
        response.once('data', () => {
          request.destroy();
          resolve();
        });
      });
      request.on('error', () => undefined);
    });
    expect(await download(url, 10_000)).toBeLessThan(1);
  });
});

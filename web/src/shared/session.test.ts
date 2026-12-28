import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminSession } from './session';

describe('adminSession', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [200, 'valid'],
    [401, 'none'],
    [502, 'unknown'], // a proxy that cannot reach the server
  ])('status %i means %s', async (status, expected) => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status }));
    expect(await adminSession()).toBe(expected);
  });

  it('a lost connection does not mean that the session is gone', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await adminSession()).toBe('unknown');
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectAdminSocket } from './socket';

// A WebSocket that the test opens and closes.
class FakeSocket {
  static made: FakeSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  closed = false;

  constructor(public url: string) {
    FakeSocket.made.push(this);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    if (this.onclose) this.onclose();
  }
}

function answerCheckSession(status: number) {
  const fetch = vi.fn(async () => new Response('{}', { status }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

describe('admin socket', () => {
  beforeEach(() => {
    FakeSocket.made = [];
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', FakeSocket);
    answerCheckSession(502); // the server is away
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('connects to /ws/admin and passes the messages on', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const received: unknown[] = [];
    const stop = connectAdminSocket((data) => received.push(data), () => false);

    expect(FakeSocket.made).toHaveLength(1);
    expect(FakeSocket.made[0].url).toBe(`ws://${window.location.host}/ws/admin`);
    FakeSocket.made[0].onmessage!({ data: '{"type":"initial_state"}' });
    FakeSocket.made[0].onmessage!({ data: 'not JSON' }); // logged, not passed on
    expect(received).toEqual([{ type: 'initial_state' }]);
    stop();
  });

  it('connects again 5 seconds after the connection closed', () => {
    const stop = connectAdminSocket(() => undefined, () => false);

    FakeSocket.made[0].close(); // the server went away
    vi.advanceTimersByTime(4999);
    expect(FakeSocket.made).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.made).toHaveLength(2);

    // ... and again each time
    FakeSocket.made[1].close();
    vi.advanceTimersByTime(5000);
    expect(FakeSocket.made).toHaveLength(3);
    stop();
  });

  // The server started again: it refuses the socket, because it forgot the session
  it('stops trying when the session has ended', async () => {
    answerCheckSession(401);
    const ended = vi.fn(() => true);
    connectAdminSocket(() => undefined, ended);

    FakeSocket.made[0].close();
    await vi.advanceTimersByTimeAsync(20000);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(FakeSocket.made).toHaveLength(1);
  });

  it('goes on when the page needs no session (a trusted address)', async () => {
    answerCheckSession(401);
    const stop = connectAdminSocket(() => undefined, () => false);
    FakeSocket.made[0].close();
    await vi.advanceTimersByTimeAsync(5000);
    expect(FakeSocket.made).toHaveLength(2);
    stop();
  });

  it('does not ask about the session when an open connection is lost', async () => {
    const fetch = answerCheckSession(401);
    const ended = vi.fn(() => true);
    const stop = connectAdminSocket(() => undefined, ended);
    FakeSocket.made[0].onopen!();
    FakeSocket.made[0].close();
    await vi.advanceTimersByTimeAsync(4999);
    expect(fetch).not.toHaveBeenCalled();
    expect(ended).not.toHaveBeenCalled();
    stop();
  });

  it('does not connect again after it was stopped', () => {
    const stop = connectAdminSocket(() => undefined, () => false);
    stop();
    expect(FakeSocket.made[0].closed).toBe(true);
    vi.advanceTimersByTime(20000);
    expect(FakeSocket.made).toHaveLength(1);
  });

  it('a stop while it waits to connect again cancels the new connection', () => {
    const stop = connectAdminSocket(() => undefined, () => false);
    FakeSocket.made[0].close();
    stop();
    vi.advanceTimersByTime(20000);
    expect(FakeSocket.made).toHaveLength(1);
  });
});

// A weak network between one student's browser and the server.
//
// Every student with a weak network opens WebQuiz through an own relay (an
// address like http://127.0.0.1:51234). The relay passes the bytes on, but late,
// slowly, and with breaks, so the browser sees what it sees on bad Wi-Fi:
//
// - latency: every request waits for a round trip, a new connection for one more;
// - speed: all connections of the student share it, so a big picture slows
//   down everything else; a connection also starts slowly, like TCP does;
// - breaks: nothing goes through for a while, and open connections may drop.
//
// A whole class can also share one access point (see `sharedLink`).

import net from 'node:net';

export interface NetworkSpec {
  /** Round trip time, in milliseconds. */
  latency: number;
  /** Speed to the student, in kbit/s. */
  down: number;
  /** Speed from the student, in kbit/s (default: a third of `down`). */
  up?: number;
  /** Breaks: after `every` seconds the network stops for `for` seconds; `drop` also closes the open connections. */
  breaks?: { every: number; for: number; drop?: boolean };
}

const FIRST_WINDOW = 14_600; // bytes a new TCP connection sends before the first confirmation
const LARGEST_WINDOW = 4_000_000;

const now = () => performance.now();
const until = (time: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, time - now())));

/** One direction of traffic. Connections take turns, a small piece at a time. */
export class Link {
  private freeAt = 0;
  constructor(private kbits: number) {}

  /** The largest piece to send at once: about 50 ms of traffic. */
  get piece(): number {
    return Math.min(65_536, Math.max(1_460, Math.round((this.kbits * 1000 * 0.05) / 8)));
  }

  /** Resolves when `bytes` have gone through. */
  async pass(bytes: number): Promise<void> {
    this.freeAt = Math.max(now(), this.freeAt) + (bytes * 8) / this.kbits;
    await until(this.freeAt);
  }
}

/** The relay of one student. */
export class WeakNetwork {
  private server: net.Server;
  private sockets = new Set<net.Socket>();
  private started = now();
  private breakTimer: ReturnType<typeof setInterval> | null = null;

  private constructor(
    private spec: NetworkSpec,
    private target: { host: string; port: number },
    private shared: Link | null,
  ) {
    const down = new Link(spec.down);
    const up = new Link(spec.up ?? spec.down / 3);
    this.server = net.createServer((browser) => {
      const server = net.connect(target);
      for (const socket of [browser, server]) {
        socket.setNoDelay(true);
        this.sockets.add(socket);
        socket.on('error', () => undefined); // a dropped connection is normal here
        socket.on('close', () => this.sockets.delete(socket));
      }
      // A download that the page cancelled must not use the network any more
      browser.on('close', () => server.destroy());
      // Opening a connection takes one round trip before the first request can go
      void this.carry(browser, server, [up], spec.latency);
      void this.carry(server, browser, shared ? [shared, down] : [down], 0);
    });
    if (spec.breaks) {
      this.breakTimer = setInterval(() => {
        if (spec.breaks!.drop) this.sockets.forEach((socket) => socket.destroy());
      }, spec.breaks.every * 1000);
    }
  }

  /** Start a relay to the server at `baseUrl`. */
  static async start(spec: NetworkSpec, baseUrl: string, shared: Link | null = null): Promise<WeakNetwork> {
    const url = new URL(baseUrl);
    const network = new WeakNetwork(spec, { host: url.hostname, port: Number(url.port) }, shared);
    await new Promise<void>((resolve) => network.server.listen(0, '127.0.0.1', () => resolve()));
    return network;
  }

  get url(): string {
    return `http://127.0.0.1:${(this.server.address() as net.AddressInfo).port}`;
  }

  /** Waits for the end of the break, when the network is in one. */
  private async back(): Promise<void> {
    const breaks = this.spec.breaks;
    if (!breaks) return;
    const passed = now() - this.started;
    const number = Math.floor(passed / (breaks.every * 1000));
    const end = this.started + (number * breaks.every + breaks.for) * 1000;
    if (number > 0) await until(end);
  }

  private async carry(from: net.Socket, to: net.Socket, links: Link[], wait: number): Promise<void> {
    const piece = Math.min(...links.map((link) => link.piece));
    let window = FIRST_WINDOW;
    let sent = 0;
    let windowStart = now();
    let arrival = 0;
    let delivered: Promise<void> = Promise.resolve();
    try {
      await until(now() + wait);
      for await (const data of from as AsyncIterable<Buffer>) {
        for (let at = 0; at < data.length; at += piece) {
          const part = data.subarray(at, at + piece);
          if (sent + part.length > window) {
            // The next, twice as big, window goes after the confirmation of this one
            await until(windowStart + this.spec.latency);
            window = Math.min(window * 2, LARGEST_WINDOW);
            sent = 0;
            windowStart = now();
          }
          sent += part.length;
          for (const link of links) await link.pass(part.length);
          await this.back();
          arrival = Math.max(arrival, now() + this.spec.latency / 2);
          delivered = until(arrival).then(() => {
            if (!to.destroyed) to.write(part);
          });
        }
      }
      await delivered;
      to.end();
    } catch {
      from.destroy();
      to.destroy();
    }
  }

  async stop(): Promise<void> {
    if (this.breakTimer) clearInterval(this.breakTimer);
    this.sockets.forEach((socket) => socket.destroy());
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}

/** A network in a few words, for the report. */
export function describeNetwork(spec: NetworkSpec | null | undefined): string {
  if (!spec) return 'good';
  const breaks = spec.breaks ? `, stops for ${spec.breaks.for} s every ${spec.breaks.every} s` : '';
  return `${spec.latency} ms, ${spec.down} kbit/s${breaks}`;
}

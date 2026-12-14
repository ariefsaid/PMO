import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { stampWorker } from '@/src/lib/build/appFileCache';

/** Runs public/sw.js against an in-memory CacheStorage and a scripted network, with no browser. */
export const SW_SOURCE = fs.readFileSync(path.resolve(__dirname, '../../public/sw.js'), 'utf8');
export const ORIGIN = 'https://app.example.test';

type Handler = (event: unknown) => void;

export class FakeCache {
  store = new Map<string, Response>();
  constructor(private origin = ORIGIN) {}
  async match(key: string | Request) {
    const k = typeof key === 'string' ? new URL(key, this.origin).pathname : new URL(key.url).pathname;
    const kept = this.store.get(k);
    if (!kept) return undefined;
    const copy = kept.clone();
    // A real cache keeps a redirected answer's flag; clone() of a test Response would drop it.
    if (kept.redirected) Object.defineProperty(copy, 'redirected', { value: true });
    return copy;
  }
  async put(key: string | Request, res: Response) {
    const k = typeof key === 'string' ? key : new URL(key.url).pathname;
    this.store.set(k, res);
  }
  async keys() { return [...this.store.keys()].map((k) => new Request(this.origin + k)); }
  async delete(k: string | Request) { return this.store.delete(typeof k === 'string' ? k : new URL(k.url).pathname); }
}

export class FakeCacheStorage {
  caches = new Map<string, FakeCache>();
  constructor(private origin = ORIGIN) {}
  async open(name: string) {
    if (!this.caches.has(name)) this.caches.set(name, new FakeCache(this.origin));
    return this.caches.get(name)!;
  }
  async keys() { return [...this.caches.keys()]; }
  async delete(name: string) { return this.caches.delete(name); }
  async match(key: string, opts: { cacheName?: string } = {}) {
    const cache = opts.cacheName ? this.caches.get(opts.cacheName) : undefined;
    return cache?.match(key);
  }
  /** Every URL kept anywhere, for "nothing but build files" assertions. */
  allKeptPaths(): string[] { return [...this.caches.values()].flatMap((c) => [...c.store.keys()]); }
}

export interface Net {
  /** every request that reached the network, as "METHOD url" */
  calls: string[];
  respond: (url: string, init?: RequestInit) => Promise<Response> | Response;
}

export function bootWorker(opts: { files: string[]; buildId: string; net: Net; caches?: FakeCacheStorage }) {
  const handlers: Record<string, Handler> = {};
  const cacheStorage = opts.caches ?? new FakeCacheStorage();
  const flags = { skipWaiting: 0, claimed: 0 };
  const self = {
    location: { origin: ORIGIN },
    registration: { navigationPreload: { enable: async () => {} } },
    addEventListener: (type: string, h: Handler) => { handlers[type] = h; },
    skipWaiting: () => { flags.skipWaiting += 1; },
    clients: { claim: async () => { flags.claimed += 1; } },
  };
  const fetchImpl = async (input: string | Request, init?: RequestInit) => {
    const req = typeof input === 'string' ? new Request(new URL(input, ORIGIN).toString(), init) : input;
    opts.net.calls.push(`${req.method} ${req.url}`);
    return opts.net.respond(req.url, init);
  };
  const source = stampWorker(SW_SOURCE, opts.files, opts.buildId);
  vm.runInNewContext(source, { self, caches: cacheStorage, fetch: fetchImpl, URL, Request, Response, Promise, JSON, Set, setTimeout, clearTimeout, Error }, { filename: 'sw.js' });

  const waits: Promise<unknown>[] = [];
  const dispatch = async (type: string, extra: Record<string, unknown> = {}) => {
    let responded: Promise<Response> | undefined;
    const event = { ...extra, waitUntil: (p: Promise<unknown>) => { waits.push(p); }, respondWith: (p: Promise<Response>) => { responded = Promise.resolve(p); } };
    handlers[type]?.(event);
    return { responded, wait: () => Promise.all(waits.splice(0)) };
  };
  const fetchEvent = (url: string, init: { method?: string; mode?: string } = {}) => {
    const request = new Request(url.startsWith('http') ? url : ORIGIN + url, { method: init.method ?? 'GET' });
    Object.defineProperty(request, 'mode', { value: init.mode ?? 'cors' });
    return dispatch('fetch', { request });
  };
  return { dispatch, fetchEvent, cacheStorage, flags, handlers };
}

export const html = (body = '<html></html>') => new Response(body, { status: 200, headers: { 'content-type': 'text/html' } });
export const js = (body = '1') => new Response(body, { status: 200, headers: { 'content-type': 'text/javascript' } });

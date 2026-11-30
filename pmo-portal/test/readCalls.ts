import { vi } from 'vitest';
import { queryClient } from '@/src/lib/queryClient';

/**
 * Counts the data reads a screen starts, at the same layer the read-budget sweep counts them: every
 * request the data client sends to /rest, /functions or /storage. The real repositories, hooks and
 * client run; only the network answer is faked. `answer` returns the body for a read (or undefined
 * for the default: an empty list, or null where one row was asked for).
 */
export interface ReadCall { method: string; name: string; search: string; single: boolean }
export type Answer = (call: ReadCall) => unknown;

export function recordReads(answer: Answer = () => undefined) {
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { staleTime: 45_000, gcTime: 300_000, retry: false, refetchOnWindowFocus: false } });
  const calls: ReadCall[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!/^\/(rest|functions|storage)\/v1\//u.test(url.pathname) || method === 'OPTIONS') {
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    }
    const single = /vnd\.pgrst\.object/u.test(headers.get('accept') ?? '');
    const call: ReadCall = { method, name: url.pathname.replace(/^\/(rest|functions|storage)\/v1\//u, '$1/'), search: decodeURIComponent(url.search), single };
    calls.push(call);
    const body = answer(call);
    const out = body === undefined ? (single ? null : []) : body;
    if (single && out === null) return new Response(JSON.stringify({ message: 'no rows', code: 'PGRST116' }), { status: 406, headers: { 'content-type': 'application/json' } });
    const h: Record<string, string> = { 'content-type': 'application/json' };
    if (method === 'HEAD') h['content-range'] = '*/0';
    return new Response(method === 'HEAD' ? null : JSON.stringify(out), { status: 200, headers: h });
  }));
  return calls;
}

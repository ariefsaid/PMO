import React from 'react';
import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { vi } from 'vitest';
import { AuthContext, type Role } from '@/src/auth/AuthContext';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/ui/Toast';
import { queryClient } from '@/src/lib/queryClient';
import { signedOutAuth } from './signedOutTestAuth';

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

/** "GET rest/procurements" style label, repeats collapsed to `×n`. */
export function summarise(calls: ReadCall[]): string[] {
  const seen = new Map<string, number>();
  for (const c of calls) seen.set(`${c.method} ${c.name}`, (seen.get(`${c.method} ${c.name}`) ?? 0) + 1);
  return [...seen].map(([k, n]) => (n > 1 ? `${k} ×${n}` : k));
}

export function ReadsHarness({ role, path, route, children, onClient }: { role: Role; path: string; route: string; children: React.ReactNode; onClient?: (client: QueryClient) => void }) {
  // The app's own singleton client (ADR-0005): hooks that name it directly (useErpItemOptions) share its cache with the provider.
  const client = queryClient;
  onClient?.(client);
  const auth = React.useMemo(() => ({
    ...signedOutAuth(),
    session: { access_token: 't' } as never,
    role,
    currentUser: { id: 'u-1', org_id: 'org-1', role, full_name: 'Test User', email: 't@example.test' } as never,
  }), [role]);
  return (
    <AuthContext.Provider value={auth}>
      <ImpersonationProvider realRole={role}>
        <QueryClientProvider client={client}>
          <ToastProvider>
            <MemoryRouter initialEntries={[path]}>
              <Routes><Route path={route} element={children} /></Routes>
            </MemoryRouter>
          </ToastProvider>
        </QueryClientProvider>
      </ImpersonationProvider>
    </AuthContext.Provider>
  );
}

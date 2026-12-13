import type { QueryClient } from '@tanstack/react-query';
import { createSessionReadClient } from '@/src/lib/supabase/client';

export function sessionTokenMatchesUser(token: string | undefined, userId: string): boolean {
  if (!token || !userId) return false;
  try {
    const payload = token.split('.')[1]?.replace(/-/g, '+').replace(/_/g, '/');
    return Boolean(payload && JSON.parse(atob(payload)).sub === userId);
  } catch { return false; }
}

/** Only add reads of non-maskable tables without price-dependent joins; RLS still scopes each request. */
export function startEarlyRouteRead(pathname: string, token: string | undefined, userId: string, isCurrent: () => boolean): ((client: QueryClient, orgId: string) => void) | undefined {
  if (!sessionTokenMatchesUser(token, userId) || !token) return;
  let key: (orgId: string) => readonly unknown[];
  let read: Promise<{ org_id: string } | { org_id: string }[] | null>;
  let reread: (orgId: string) => Promise<{ org_id: string } | { org_id: string }[] | null>;
  if (pathname === '/projects') {
    const scopedClient = createSessionReadClient(token);
    key = (orgId) => ['projects', orgId];
    reread = (orgId) => import('./repositories/projects').then(({ sessionProjectReads }) => sessionProjectReads.list(scopedClient, orgId));
    read = import('./repositories/projects').then(({ sessionProjectReads }) => sessionProjectReads.list(scopedClient));
  } else {
    const match = /^\/projects\/([^/]+)(?:\/.*)?\/?$/.exec(pathname);
    if (!match || match[1] === 'new' || match[1] === 'work-in-hand') return;
    let id: string;
    try { id = decodeURIComponent(match[1]); } catch { return; }
    const scopedClient = createSessionReadClient(token);
    key = (orgId) => ['project', orgId, id];
    reread = (orgId) => import('./repositories/projects').then(({ sessionProjectReads }) => sessionProjectReads.getWithRefs(scopedClient, id, orgId));
    read = import('./repositories/projects').then(({ sessionProjectReads }) => sessionProjectReads.getWithRefs(scopedClient, id));
  }
  // The session can change or bootstrap can fail before the read settles.
  void read.catch(() => undefined);
  return (client, orgId) => {
    if (!isCurrent()) return;
    void client.prefetchQuery({ queryKey: key(orgId), queryFn: async () => {
      const readCurrent = async () => {
        if (!isCurrent()) throw new Error('Session changed');
        const value = await reread(orgId);
        if (!isCurrent()) throw new Error('Session changed');
        const rows = Array.isArray(value) ? value : value ? [value] : [];
        if (rows.some((row) => row.org_id !== orgId)) throw new Error('Organisation changed');
        return value;
      };
      let data: Awaited<typeof read>;
      try { data = await read; } catch { return readCurrent(); }
      if (!isCurrent()) throw new Error('Session changed');
      const rows = Array.isArray(data) ? data : data ? [data] : [];
      // An empty response has no tenant marker, so it cannot establish which org answered.
      if (!rows.length || rows.some((row) => row.org_id !== orgId)) return readCurrent();
      return data;
    } });
  };
}

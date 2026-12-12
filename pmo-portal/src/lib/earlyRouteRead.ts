import type { QueryClient } from '@tanstack/react-query';

/** Reads here must be independent of profile and price visibility; RLS still scopes each request. */
export function startEarlyRouteRead(pathname: string): ((client: QueryClient, orgId: string) => void) | undefined {
  let key: (orgId: string) => readonly unknown[];
  let read: Promise<{ org_id: string } | { org_id: string }[] | null>;
  let reread: () => Promise<{ org_id: string } | { org_id: string }[] | null>;
  if (pathname === '/projects') {
    key = (orgId) => ['projects', orgId];
    reread = () => import('./repositories/projects').then(({ projectRepository }) => projectRepository.list());
  } else {
    const match = /^\/projects\/([^/]+)(?:\/.*)?\/?$/.exec(pathname);
    if (!match || match[1] === 'new' || match[1] === 'work-in-hand') return;
    let id: string;
    try { id = decodeURIComponent(match[1]); } catch { return; }
    key = (orgId) => ['project', orgId, id];
    reread = () => import('./repositories/projects').then(({ projectRepository }) => projectRepository.getWithRefs(id));
  }
  read = reread();
  // The session can change or bootstrap can fail before the read settles.
  void read.catch(() => undefined);
  return (client, orgId) => {
    void client.prefetchQuery({ queryKey: key(orgId), queryFn: async () => {
      let data: Awaited<typeof read>;
      try { data = await read; } catch { return reread(); }
      const rows = Array.isArray(data) ? data : data ? [data] : [];
      // An empty response has no tenant marker, so it cannot establish which org answered.
      if (!rows.length || rows.some((row) => row.org_id !== orgId)) return reread();
      return data;
    } });
  };
}

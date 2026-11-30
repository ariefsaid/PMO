import { vi } from 'vitest';

/**
 * Counts the data reads a screen starts: every awaited table query, RPC, function call or storage call on the
 * Supabase client is one read, named by its table or function. Answers are empty and settled, so what is counted
 * is the reads a screen starts on open, never the figures. Use with `vi.mock('@/src/lib/supabase/client', ...)`
 * (see `mockSupabaseForReadCount`).
 */
export const readLog: string[] = [];

function chain(name: string, empty: unknown = []): unknown {
  const target = () => undefined;
  const self: unknown = new Proxy(target, {
    get(_t, prop) {
      if (prop === 'then') {
        return (resolve: (v: unknown) => unknown) => { readLog.push(name); return Promise.resolve({ data: empty, error: null, count: 0, status: 200 }).then(resolve); };
      }
      if (prop === 'maybeSingle' || prop === 'single') return () => chain(name, null);
      return () => self;
    },
    apply: () => self,
  });
  return self;
}

export const countingSupabase = {
  from: (table: string) => chain(table),
  rpc: (fn: string) => chain(`rpc:${fn}`, null),
  functions: { invoke: (fn: string) => { readLog.push(`fn:${fn}`); return Promise.resolve({ data: null, error: null }); } },
  storage: { from: (bucket: string) => ({ createSignedUrl: () => { readLog.push(`storage:${bucket}`); return Promise.resolve({ data: null, error: null }); } }) },
  auth: { getSession: () => Promise.resolve({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }) },
  channel: () => ({ on: () => ({ subscribe: () => undefined }), subscribe: () => undefined, unsubscribe: () => undefined }),
  removeChannel: () => undefined,
};

/** The reads logged so far, as `name: count`. */
export function readSummary(): Record<string, number> {
  return readLog.reduce<Record<string, number>>((acc, name) => ({ ...acc, [name]: (acc[name] ?? 0) + 1 }), {});
}

export const resetReads = () => { readLog.length = 0; };
export { vi };

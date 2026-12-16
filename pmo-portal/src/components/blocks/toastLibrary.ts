/**
 * #3534 — the toast library stays off the startup path. It loads on the first notice, once.
 * A failed load is forgotten so the next notice tries again.
 */
export type SonnerModule = typeof import('sonner');

let loaded: SonnerModule | null = null;
let loading: Promise<SonnerModule> | null = null;

/** The library, or null while it has not arrived. */
export const getSonner = (): SonnerModule | null => loaded;

export const loadSonner = (): Promise<SonnerModule> => {
  loading ??= import('sonner').then(
    (module) => (loaded = module),
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
};

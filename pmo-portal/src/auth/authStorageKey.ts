/**
 * The storage key the Supabase client keeps its session under. It is the library default
 * (`sb-<first label of the project host>-auth-token`), spelled out so the client and the
 * tab-to-tab sign-out listener always agree on it.
 */
export function authStorageKey(url: string | undefined = import.meta.env.VITE_SUPABASE_URL): string | null {
  if (!url) return null;
  try {
    return `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;
  } catch {
    return null;
  }
}

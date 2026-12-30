import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';
import { abortedAwareFetch } from './abortedFetch';
import { createReadTimeoutFetch } from './readTimeoutFetch';
import { createPriceVisibilityFetch } from '../priceVisibilityFetch';
import { recoverySession } from '../../auth/recoverySession';
import { authStorageKey } from '../../auth/authStorageKey';
import { signedOutGate } from '../../auth/signedOutGate';
import { offlineFrame } from '../../auth/offlineFrame';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url) throw new Error('Missing VITE_SUPABASE_URL — copy .env.example to .env.local and set it.');
if (!anonKey) throw new Error('Missing VITE_SUPABASE_ANON_KEY — copy .env.example to .env.local and set it.');

// Singleton browser client (ADR-0002). Anon key is public by design; auth is enforced by RLS.
// ⚑ The annotation is load-bearing: with the full schema in `Database`, TS7056 fires on the un-annotated declaration
// ("inferred type exceeds the maximum length the compiler will serialize") and the whole module stops typechecking.
export const supabase: SupabaseClient<Database> = createClient<Database>(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: authStorageKey() ?? undefined },
  global: { fetch: signedOutGate.wrap(offlineFrame.wrap(createPriceVisibilityFetch(createReadTimeoutFetch(abortedAwareFetch)))) },
});
supabase.auth.onAuthStateChange((event, session) => recoverySession.record(event, session));

/** A read-only caller supplies the session credential explicitly instead of consulting shared storage. */
export function createSessionReadClient(accessToken: string): SupabaseClient<Database> {
  return createClient<Database>(url, anonKey, {
    accessToken: async () => accessToken,
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: signedOutGate.wrap(offlineFrame.wrap(createPriceVisibilityFetch(createReadTimeoutFetch(abortedAwareFetch)))) },
  });
}

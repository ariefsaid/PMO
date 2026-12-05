import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';
import { abortedAwareFetch } from './abortedFetch';
import { createReadTimeoutFetch } from './readTimeoutFetch';
import { createPriceVisibilityFetch } from '../priceVisibilityFetch';
import { recoverySession } from '../../auth/recoverySession';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url) throw new Error('Missing VITE_SUPABASE_URL — copy .env.example to .env.local and set it.');
if (!anonKey) throw new Error('Missing VITE_SUPABASE_ANON_KEY — copy .env.example to .env.local and set it.');

// Singleton browser client (ADR-0002). Anon key is public by design; auth is enforced by RLS.
// ⚑ The annotation is load-bearing: with the full schema in `Database`, TS7056 fires on the un-annotated declaration
// ("inferred type exceeds the maximum length the compiler will serialize") and the whole module stops typechecking.
export const supabase: SupabaseClient<Database> = createClient<Database>(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  global: { fetch: createPriceVisibilityFetch(createReadTimeoutFetch(abortedAwareFetch)) },
});
{
  const original = supabase.auth.getSession.bind(supabase.auth);
  let n = 0;
  (supabase.auth as { getSession: typeof original }).getSession = async () => { const i = n++; performance.mark('auth:getSession:start:' + i); try { return await original(); } finally { performance.mark('auth:getSession:end:' + i); } };
}
supabase.auth.onAuthStateChange((event, session) => recoverySession.record(event, session));

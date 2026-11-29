import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';
import { createReadTimeoutFetch } from './readTimeoutFetch';
import { createPriceVisibilityFetch } from '../priceVisibilityFetch';
import { recoverySession } from '../../auth/recoverySession';
import { apiTarget } from './sameOriginApi';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url) throw new Error('Missing VITE_SUPABASE_URL — copy .env.example to .env.local and set it.');
if (!anonKey) throw new Error('Missing VITE_SUPABASE_ANON_KEY — copy .env.example to .env.local and set it.');

// Singleton browser client (ADR-0002). Anon key is public by design; auth is enforced by RLS.
// ⚑ The annotation is load-bearing: with the full schema in `Database`, TS7056 fires on the un-annotated declaration
// ("inferred type exceeds the maximum length the compiler will serialize") and the whole module stops typechecking.
// VITE_API_SAME_ORIGIN=true sends reads and sign-in to this page's own origin (no CORS preflight; ADR-0129 draft). Default off.
const target = apiTarget(url, import.meta.env.VITE_API_SAME_ORIGIN, typeof window === 'undefined' ? undefined : window.location.origin);
export const supabase: SupabaseClient<Database> = createClient<Database>(target.clientUrl, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, ...(target.storageKey ? { storageKey: target.storageKey } : {}) },
  global: { fetch: target.wrapFetch(createPriceVisibilityFetch(createReadTimeoutFetch())) },
});
supabase.auth.onAuthStateChange((event, session) => recoverySession.record(event, session));

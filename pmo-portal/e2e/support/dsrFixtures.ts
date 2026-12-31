import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** A client signed in as a disposable person, to make the calls their screens make without driving every screen. */
export async function asUser(u: { email: string; password: string }): Promise<SupabaseClient> {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? '';
  const anon = process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY ?? '';
  const c = createClient(url, anon, { auth: { persistSession: false } });
  const r = await c.auth.signInWithPassword({ email: u.email, password: u.password });
  if (r.error) throw r.error;
  return c;
}

/** One database function call that must answer. */
export async function call(c: SupabaseClient, fn: string, args: object): Promise<unknown> {
  const r = await c.rpc(fn, args);
  if (r.error) throw new Error(`${fn}: ${r.error.message}`);
  return r.data;
}

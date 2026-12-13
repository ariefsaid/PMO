import type { supabase } from './client';

/** The app's typed database client. Repositories take it as a parameter, so they name it here and never import the client itself. */
export type AppSupabaseClient = typeof supabase;

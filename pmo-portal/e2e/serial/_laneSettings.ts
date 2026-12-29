// @e2e-isolation: serial — names the settings the ERP-bed specs need; reads the environment only.
/**
 * A spec that finds the served lane up but its settings incomplete must say WHICH setting is missing (#3373).
 * Only names are ever printed, never a value. The list is in `docs/environments.md` "ERPNext v15 dev bed".
 */
import { secretRefEnvPrefix } from '../../src/lib/adapterSeam/erpnext/credentials';

type Env = Record<string, string | undefined>;

/** One entry per setting; any of the names in an entry satisfies it. */
const LANE_SETTINGS: readonly (readonly string[])[] = [
  ['SUPABASE_URL', 'VITE_SUPABASE_URL'],
  ['VITE_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY'],
  ['SUPABASE_SERVICE_ROLE_KEY'],
  ['ERPNEXT_BENCH_API_KEY'],
  ['ERPNEXT_BENCH_API_SECRET'],
];

/** The error text for a lane that is up but incomplete. */
export function laneIncomplete(ac: string, env: Env = process.env): string {
  const missing = LANE_SETTINGS.filter((names) => !names.some((name) => env[name])).map((names) => names.join(' or '));
  return `${ac}: the served lane is up (SUPABASE_FUNCTIONS_URL set) but these settings are missing: ${missing.join(', ')}. ` +
    'See docs/environments.md "ERPNext v15 dev bed" (never a silent skip).';
}

/**
 * The key pair behind a binding's `secret_ref` is read by the SERVED functions, and may be set only for them. The test
 * process cannot see that, so it never checks the pair up front: it names the pair once the function reports it unresolved.
 */
export function servedPairHint(secretRef: string, responseBody: string): string {
  if (!responseBody.includes('credentials unresolved')) return '';
  const prefix = secretRefEnvPrefix(secretRef);
  return ` Set ${prefix}_KEY and ${prefix}_SECRET for the served functions (scripts/serve-functions.sh forwards them).`;
}

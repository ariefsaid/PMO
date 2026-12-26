#!/usr/bin/env node
/**
 * Show or change the three hosted database settings that depend on the server size.
 * SIZES below is the only place that holds the numbers. How they were found: docs/runbooks/server-size.md.
 *
 *   node scripts/server-size.mjs                                  show the live values beside each size
 *   node scripts/server-size.mjs free                             show what would change, change nothing
 *   OWNER_OK="<owner's words>" node scripts/server-size.mjs free --apply
 *
 * Sizes: free, pro (1 GB, Micro), default (Supabase's own values, the way back).
 * Needs SUPABASE_PROJECT_REF and SUPABASE_ACCESS_TOKEN (from op-get.sh, never a file).
 * A change of `buffer` restarts the database: a short outage.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SIZES = {
  //         API connections   database buffer   keep query plans in each connection
  free:    { connections: 3,    buffer: '50MB',   keepPlans: false },
  pro:     { connections: 4,    buffer: '64MB',   keepPlans: false },
  default: { connections: 10,   buffer: null,     keepPlans: null },
};

const PLANS_SETTING = 'pgrst.db_prepared_statements';
const READ_PLANS = `select split_part(c, '=', 2) as value from pg_db_role_setting s, unnest(s.setconfig) c
  where s.setrole = 'authenticator'::regrole and c like '${PLANS_SETTING}=%'`;

/** The Management API of one project. `fetchImpl` is injected in the tests. */
export function projectApi({ ref, token, fetchImpl = fetch }) {
  const call = async (method, route, body) => {
    const res = await fetchImpl(`https://api.supabase.com/v1/projects/${ref}${route}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${method} ${route}: HTTP ${res.status} ${await res.text()}`);
    return res.json().catch(() => null);
  };
  return {
    async read() {
      const [api, database, plans] = await Promise.all([
        call('GET', '/postgrest'),
        call('GET', '/config/database/postgres'),
        call('POST', '/database/query/read-only', { query: READ_PLANS }),
      ]);
      return {
        connections: api.db_pool ?? null,
        buffer: database.shared_buffers ?? null,
        keepPlans: plans.length ? plans[0].value === 'true' : null,
      };
    },
    async write(setting, value) {
      if (setting === 'connections') return call('PATCH', '/postgrest', { db_pool: value });
      if (setting === 'keepPlans') {
        const change = value === null ? `reset ${PLANS_SETTING}` : `set ${PLANS_SETTING} = '${value}'`;
        return call('POST', '/database/query', {
          query: `alter role authenticator in database postgres ${change}; notify pgrst, 'reload config';`,
        });
      }
      if (value !== null) return call('PATCH', '/config/database/postgres', { shared_buffers: value, restart_database: true });
      // PUT replaces the whole set, so leaving the buffer out returns it to Supabase's value.
      const others = await call('GET', '/config/database/postgres');
      delete others.shared_buffers;
      return call('PUT', '/config/database/postgres', { ...others, restart_database: true });
    },
  };
}

/** The settings whose live value differs from the wanted size. The buffer comes last, because it restarts the database. */
export function changesFor(live, size) {
  return ['connections', 'keepPlans', 'buffer']
    .filter((setting) => live[setting] !== SIZES[size][setting])
    .map((setting) => ({ setting, from: live[setting], to: SIZES[size][setting] }));
}

async function main([size, flag]) {
  const { SUPABASE_PROJECT_REF: ref, SUPABASE_ACCESS_TOKEN: token, OWNER_OK } = process.env;
  if (!ref || !token || (size && !Object.hasOwn(SIZES, size)) || (flag && flag !== '--apply')) {
    throw new Error('usage: SUPABASE_PROJECT_REF=.. SUPABASE_ACCESS_TOKEN=.. node scripts/server-size.mjs [free|pro|default] [--apply]');
  }
  if (flag && !OWNER_OK) throw new Error('OWNER_OK is required: the owner\'s words that name production');

  const api = projectApi({ ref, token });
  const live = await api.read();
  console.table({ live, ...SIZES });
  if (!size) return;

  const changes = changesFor(live, size);
  if (!changes.length) return console.log(`The server already has the "${size}" settings.`);
  for (const { setting, from, to } of changes) {
    console.log(`${flag ? 'Changing' : 'Would change'} ${setting}: ${from} -> ${to}`);
    if (flag) await api.write(setting, to);
  }
  if (flag) console.table({ now: await api.read() });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`✗ ${error.message}`);
    process.exitCode = 1;
  });
}

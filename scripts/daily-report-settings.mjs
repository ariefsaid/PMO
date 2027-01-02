#!/usr/bin/env node
/**
 * Print every setting and list of one organisation that the daily site report and the daily sales report read, with the
 * commit of the build (#3954). Two lists from one build show what differs between two organisations: save each and use diff.
 *
 * It signs in as an ordinary Admin of the organisation with the public key, reads, and signs out. It writes nothing, and it
 * accepts only a stack on this computer (localhost or 127.0.0.1). It reads four variables and never prints them:
 *
 *   PMO_SUPABASE_URL     the address of the local stack
 *   PMO_SUPABASE_KEY     its public (anon or publishable) key. A service key is refused.
 *   PMO_ADMIN_EMAIL, PMO_ADMIN_PASSWORD     the sign-in of the Admin
 *
 * The run against a local stack with the seeded demo Admin (`supabase start`, `supabase db reset` first; from the repo root):
 *
 *   PMO_SUPABASE_URL=http://127.0.0.1:54321 \
 *   PMO_SUPABASE_KEY="$(supabase status -o env | sed -n 's/^ANON_KEY="\(.*\)"$/\1/p')" \
 *   PMO_ADMIN_EMAIL=admin@acme.test PMO_ADMIN_PASSWORD='Passw0rd!dev' \
 *   node scripts/daily-report-settings.mjs
 *
 * That sign-in is the made-up local one of supabase/seed.sql. Exit code 0: the list is printed. 1: a read or the sign-in was
 * refused, and nothing is printed. 2: a variable is missing or not accepted.
 *
 * Not in the list: crews and people (names of persons), and rates and contract items (amounts of a project, not settings).
 * Needs `npm ci` in pmo-portal/.
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { fetchAllPages } from '../pmo-portal/src/lib/pagedRead.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VARIABLES = ['PMO_SUPABASE_URL', 'PMO_SUPABASE_KEY', 'PMO_ADMIN_EMAIL', 'PMO_ADMIN_PASSWORD'];

/** The settings on the organisation itself that get_daily_report_steps does not give. */
export const ORGANISATION_COLUMNS = Object.freeze(['name', 'qs_report_revenue_enabled', 'dsr_stock_issue', 'dsr_stock_issue_items', 'default_currency', 'default_timezone']);

/** The optional fields of a line that every organisation has (migration 3187). They are fixed in the build, not a setting. */
export const STANDARD_FIELDS = Object.freeze([
  { name: 'sub area', key: 'subArea', max: 200 }, { name: 'scope of work', key: 'scopeOfWork', max: 200 }, { name: 'remark', key: 'remark', max: 500 },
]);

/** A refusal in our own words. The text of the server can repeat the address or the email, so only its code is shown. */
class Refused extends Error {}
const code = (error) => error?.code ?? error?.status ?? 'no code';

const quote = (text) => JSON.stringify(text);
const live = (row) => (row.archived_at ? 'archived' : 'live');

/** The lists: the table, its columns, the name of a line, and how one row is written. */
const LISTS = [
  ['organisation column', 'dsr_line_columns', 'id, label, kind, options, sort_order, archived_at',
    (r) => `${quote(r.label)} | ${r.kind}, order ${r.sort_order}, ${live(r)}${r.kind === 'choice' ? `, choices ${r.options.map(quote).join(', ')}` : ''}`],
  ['work order type', 'work_order_types', 'id, label, archived_at', (r) => `${quote(r.label)} | ${live(r)}`],
  ['area', 'work_order_areas', 'id, code, name, archived_at', (r) => `${quote(r.code)} ${quote(r.name)} | ${live(r)}`],
  ['idle reason', 'dsr_idle_reasons', 'id, label, archived_at', (r) => `${quote(r.label)} | ${live(r)}`],
  ['weather condition', 'dsr_weather_conditions', 'id, label, archived_at', (r) => `${quote(r.label)} | ${live(r)}`],
  ['site checkpoint', 'site_checkpoint_templates', 'id, position, name, marks_work_start, due_time, grace_minutes, photo_required',
    (r) => `${r.position} ${quote(r.name)} | due ${r.due_time.slice(0, 5)}, ${r.grace_minutes} minutes of grace${r.marks_work_start ? ', marks the start of work' : ''}${r.photo_required ? ', needs a photo' : ''}`],
  ['rate variant', 'rate_catalogue_variants', 'id, name, is_default, projects(name)',
    (r) => `${quote(r.projects.name)} ${quote(r.name)} | ${r.is_default ? 'default' : 'not default'}`],
  ['stage weight', 'rate_catalogue_stage_weights', 'id, stage, weight:weight_pct::text, position, effective_from, rate_catalogue_items(item_code, projects(name))',
    (r) => `${quote(r.rate_catalogue_items.projects.name)} ${quote(r.rate_catalogue_items.item_code)} ${quote(r.stage)} | ${r.weight}%, order ${r.position}, from ${r.effective_from}`],
];

/** Read one thing, or stop: a part of the list would look like the whole. */
async function read(what, query) {
  let answer;
  try { answer = await query(); } catch (error) { throw new Refused(`The ${what} could not be read (${code(error)}).`); }
  if (answer?.error) throw new Refused(`The ${what} could not be read (${code(answer.error)}).`);
  return answer;
}

async function settings(client, userId) {
  const { data: profile } = await read('profile', () => client.from('profiles').select('id, role, status, org_id').eq('id', userId).maybeSingle());
  if (profile?.role !== 'Admin' || profile.status !== 'active') throw new Refused('Sign in as an active Admin: another role reads only a part of the lists.');

  const [{ data: org }, { data: steps }, ...lists] = await Promise.all([
    read('organisation settings', () => client.from('organizations').select(`id, ${ORGANISATION_COLUMNS.join(', ')}`).eq('id', profile.org_id).maybeSingle()),
    read('check step settings', () => client.rpc('get_daily_report_steps')),
    ...LISTS.map(([name, table, columns]) => read(`list of each ${name}`, () => fetchAllPages((from, to) => client.from(table).select(columns).order('id').range(from, to)))),
  ]);
  if (!org || ORGANISATION_COLUMNS.some((c) => org[c] === undefined)) throw new Refused('The organisation settings are not in the expected form.');
  const flags = ['check_step', 'checker_sees_revenue', 'built_in_roles_enabled'], roleLists = ['enter_roles', 'check_roles', 'validate_roles'];
  if (!steps || flags.some((k) => typeof steps[k] !== 'boolean') || roleLists.some((k) => !Array.isArray(steps[k]))) {
    throw new Refused('The check step settings are not in the expected form.');
  }

  const onOff = (value) => (value ? 'on' : 'off');
  const roles = (keys) => [...keys].sort().join(', ') || '(none)';
  return [
    `organisation | name | ${quote(org.name)}`,
    `setting | check step | ${onOff(steps.check_step)}`,
    `setting | roles that enter | ${roles(steps.enter_roles)}`,
    `setting | roles that check | ${roles(steps.check_roles)}`,
    `setting | roles that validate | ${roles(steps.validate_roles)}`,
    `setting | a checker sees revenue | ${onOff(steps.checker_sees_revenue)}`,
    `setting | built-in roles | ${onOff(steps.built_in_roles_enabled)}`,
    `setting | a quantity surveyor sees validated revenue | ${onOff(org.qs_report_revenue_enabled)}`,
    `setting | stock issue from a validated report | ${onOff(org.dsr_stock_issue)}`,
    `setting | stock issue items | ${org.dsr_stock_issue_items}`,
    `setting | default currency | ${org.default_currency}`,
    `setting | time zone | ${org.default_timezone}`,
    ...STANDARD_FIELDS.map((f) => `standard field | ${f.name} | text, at most ${f.max} characters`),
    'sub area | (none) | there is no list: a person writes it on each line',
    ...LISTS.flatMap(([name, , , write], i) => (lists[i].length === 0 ? [`${name} | (none)`] : lists[i].map((row) => `${name} | ${write(row)}`))),
  ].sort(); // by character code, so the order is the same on every computer
}

/** True only for a plain address on this computer. Everything after it, such as a user name before an @, is refused. */
function isLocal(text) {
  let url;
  try { url = new URL(text); } catch { return false; }
  return ['http:', 'https:'].includes(url.protocol) && ['localhost', '127.0.0.1'].includes(url.hostname) && !url.username && !url.password;
}

/** True for the anon key of a stack and for a publishable key. Everything else is refused, a service key first of all. */
function isPublicKey(key) {
  if (/^sb_publishable_/.test(key)) return true;
  try { return JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8')).role === 'anon'; } catch { return false; }
}

/**
 * A local address that forwards would carry the password to another computer, so a redirect is refused. A failed connection
 * is answered as an error, because the client library prints a thrown one with the address in it.
 */
const REQUEST_TIMEOUT_MS = 30_000;
export async function fetchLocal(input, init = {}, timeout = REQUEST_TIMEOUT_MS) {
  const signal = AbortSignal.any([AbortSignal.timeout(timeout), ...(init.signal ? [init.signal] : [])]);
  try { return await fetch(input, { ...init, signal, redirect: 'error' }); } catch {
    // The library gives the code on only for a status below 500.
    return Response.json({ code: 'no_connection', error_code: 'no_connection', message: 'no connection' }, { status: 421 });
  }
}

function makeLocalClient(url, key) {
  const { createClient } = createRequire(path.join(root, 'pmo-portal', 'package.json'))('@supabase/supabase-js');
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchLocal },
  });
}

function readBuildCommit() {
  const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  const head = git('rev-parse', 'HEAD');
  if (head.status !== 0) throw new Refused('The commit of the build could not be read.');
  return `${head.stdout.trim()}${git('status', '--porcelain').stdout ? ' with changes that are not committed' : ''}`;
}

export async function main(env, { makeClient = makeLocalClient, readCommit = readBuildCommit, out = console.log, err = console.error } = {}) {
  const missing = VARIABLES.filter((name) => !env[name]);
  if (missing.length > 0) { err(`Set ${missing.join(', ')}. The header of this script shows the command.`); return 2; }
  if (!isLocal(env.PMO_SUPABASE_URL)) { err('PMO_SUPABASE_URL is not a local address. Only localhost and 127.0.0.1 are accepted.'); return 2; }
  if (!isPublicKey(env.PMO_SUPABASE_KEY)) { err('PMO_SUPABASE_KEY is not the public key of the stack (anon or publishable).'); return 2; }

  let client, signedIn = false;
  try {
    const commit = readCommit();
    client = makeClient(env.PMO_SUPABASE_URL, env.PMO_SUPABASE_KEY);
    const { data, error } = await client.auth.signInWithPassword({ email: env.PMO_ADMIN_EMAIL, password: env.PMO_ADMIN_PASSWORD });
    if (error || !data?.user) throw new Refused(`The sign-in was refused (${code(error)}).`);
    signedIn = true;
    const lines = await settings(client, data.user.id);
    out([`Build commit: ${commit}`, ...lines].join('\n'));
    return 0;
  } catch (error) {
    err(error instanceof Refused ? error.message : `The list could not be made (${error?.name ?? 'unknown fault'}).`);
    return 1;
  } finally {
    if (signedIn) await client.auth.signOut({ scope: 'local' }).catch(() => {});
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.env);
}

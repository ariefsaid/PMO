import assert from 'node:assert/strict';
import test from 'node:test';
import { SIZES, changesFor, projectApi } from './server-size.mjs';

/** A pretend Management API: answers by "METHOD /route" and records every call. */
function pretend(answers) {
  const calls = [];
  const fetchImpl = async (url, { method, body }) => {
    const route = url.replace('https://api.supabase.com/v1/projects/ref1', '');
    calls.push([method, route, body && JSON.parse(body)]);
    const answer = answers[`${method} ${route}`] ?? {};
    return { ok: !answer.status, status: answer.status ?? 200, json: async () => answer, text: async () => 'refused' };
  };
  return { api: projectApi({ ref: 'ref1', token: 't', fetchImpl }), calls };
}

test('reads the live settings, and an unset one as null', async () => {
  const { api } = pretend({
    'GET /postgrest': { db_pool: 4 },
    'GET /config/database/postgres': {},
    'POST /database/query/read-only': [{ value: 'false' }],
  });
  assert.deepEqual(await api.read(), { connections: 4, buffer: null, keepPlans: false });
});

test('lists only what differs, with the restart last', () => {
  assert.deepEqual(changesFor(SIZES.free, 'free'), []);
  assert.deepEqual(changesFor(SIZES.free, 'pro').map((c) => c.setting), ['connections', 'buffer']);
  assert.equal(changesFor(SIZES.default, 'free').at(-1).setting, 'buffer');
});

test('the way back removes the buffer and keeps the other database settings', async () => {
  const { api, calls } = pretend({ 'GET /config/database/postgres': { shared_buffers: '48MB', work_mem: '4MB' } });
  await api.write('buffer', null);
  assert.deepEqual(calls.at(-1), ['PUT', '/config/database/postgres', { work_mem: '4MB', restart_database: true }]);
});

test('query plans are set and reset for the API role only', async () => {
  const { api, calls } = pretend({});
  await api.write('keepPlans', false);
  await api.write('keepPlans', null);
  assert.match(calls[0][2].query, /^alter role authenticator in database postgres set pgrst\.db_prepared_statements = 'false'; notify pgrst/);
  assert.match(calls[1][2].query, /^alter role authenticator in database postgres reset pgrst\.db_prepared_statements; notify pgrst/);
});

test('a refused call stops with the reason', async () => {
  const { api } = pretend({ 'PATCH /postgrest': { status: 403 } });
  await assert.rejects(api.write('connections', 3), /PATCH \/postgrest: HTTP 403 refused/);
});

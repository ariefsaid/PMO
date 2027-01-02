import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLog } from './plan-memory.mjs';

const line = (user, text) => `10.0.0.1 2027-01-02 10:00:00 UTC [1] ${user}@postgres ${text}`;

test('a statement of the API gets its parameters, also over more than one line', () => {
  const log = [line('authenticator', 'LOG:  execute 1: select $1,'), '\t$2, $10', line('authenticator', "DETAIL:  Parameters: $1 = 'it''s', $2 = NULL, $10 = 'a"), "\tb'"].join('\n');
  assert.deepEqual(parseLog(log), ["select 'it''s',\nNULL, 'a\nb'"]);
});

test('a scheduled job that logs between two statements of the API is left out', () => {
  const log = [line('authenticator', 'LOG:  execute 1: BEGIN'), line('postgres', 'LOG:  statement: select tick()'), '\tfrom job', line('authenticator', 'LOG:  execute 2: COMMIT')].join('\n');
  assert.deepEqual(parseLog(log), ['BEGIN', 'COMMIT']);
});

test('the body of a call keeps its type', () => {
  const log = [line('authenticator', 'LOG:  execute 1: SELECT $1 AS json_data'), line('authenticator', "DETAIL:  Parameters: $1 = '{}'")].join('\n');
  assert.deepEqual(parseLog(log), ["SELECT '{}'::json AS json_data"]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { scope } from './ci-test-scope.mjs';

// #3252 (owner-approved row 3): above 400 the AFFECTED set is split across eight shards instead of
// running the whole suite; the push to dev still runs everything.
test('actual affected selection over 400 files runs the affected set on eight shards, regardless of changed paths', () => {
  const changes = [{ status: 'M', path: 'pmo-portal/src/lib/example.ts' }];
  const small = scope(changes, { affectedTestCount: 400 });
  assert.deepEqual([small.unit, small.shards], ['affected', 1]);
  assert.deepEqual(small, scope(changes));
  const broad = scope(changes, { affectedTestCount: 401 });
  assert.deepEqual([broad.unit, broad.shards], ['affected', 8]);
  assert.match(broad.reason, /401 affected tests > 400: sharded x8/);
  // A full trigger (dependencies, config, setup, ci.yml) still wins over the count.
  assert.equal(scope([{ status: 'M', path: 'pmo-portal/package.json' }], { affectedTestCount: 401 }).unit, 'full');
  assert.deepEqual([broad.pgtap, broad.deno], [small.pgtap, small.deno]);
});

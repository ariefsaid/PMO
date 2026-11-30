import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readName, compareBudget, lowerBudget, measureReads, screenReady } from './read-budget-core.mjs';

test('counts sweep data endpoints, excluding auth, static and preflight', () => {
  for (const path of ['/rest/v1/projects', '/rest/v1/rpc/totals', '/functions/v1/report', '/storage/v1/object/a']) {
    assert.equal(readName(`http://127.0.0.1:54321${path}`, 'POST', 'http://127.0.0.1:54321'), path);
  }
  for (const [url, method] of [['http://127.0.0.1:54321/auth/v1/token', 'POST'], ['http://localhost:3000/app.js', 'GET'], ['http://127.0.0.1:54321/rest/v1/projects', 'OPTIONS']]) {
    assert.equal(readName(url, method, 'http://127.0.0.1:54321'), null);
  }
});
test('each phase fails above its ceiling and reports names', () => {
  const ceiling = { first: 8, total: 15 };
  assert.deepEqual(compareBudget({ first: 8, total: 15, names: [] }, ceiling), []);
  assert.match(compareBudget({ first: 9, total: 16, names: ['projects'] }, ceiling).join(' '), /first=9 ceiling=8.*total=16 ceiling=15.*projects/);
  assert.throws(() => compareBudget({ first: 0, total: 0 }, { first: null, total: null }), /unmeasured/);
});
test('ratchet lowers phases independently, never raises, preserves metadata', () => {
  assert.deepEqual(lowerBudget({ route: '/', role: 'admin', first: 20, total: 30 }, { first: 12, total: 35 }), { route: '/', role: 'admin', first: 12, total: 30 });
  assert.throws(() => lowerBudget({ first: null, total: null }, { first: 1, total: 2 }), /unmeasured/);
});

import { EventEmitter } from 'node:events';
function fakePage(finish = true) {
  const page = new EventEmitter();
  page.waitForTimeout = async () => {};
  page.url = () => 'http://localhost:4173/projects';
  page.evaluate = async (fn) => fn.toString().includes('let changed') ? false : true;
  page.goto = async () => {
    const request = { resourceType: () => 'fetch', url: () => 'http://127.0.0.1:54321/rest/v1/projects', method: () => 'GET' };
    page.emit('request', request);
    if (finish) page.emit('requestfinished', request);
  };
  return page;
}
test('measures both phases and always removes listeners', async (t) => {
  let now = 0;
  t.mock.method(Date, 'now', () => now += 1000);
  const page = fakePage();
  assert.deepEqual(await measureReads(page, page.url(), 'http://127.0.0.1:54321'), { first: 1, total: 1, names: ['GET /rest/v1/projects'] });
  assert.equal(page.listenerCount('request'), 0);
});
test('unfinished reads fail rather than supplying a low ceiling', async (t) => {
  let now = 0;
  t.mock.method(Date, 'now', () => now += 1000);
  const page = fakePage(false);
  await assert.rejects(measureReads(page, page.url(), 'http://127.0.0.1:54321'), /did not settle/);
  assert.equal(page.listenerCount('requestfailed'), 0);
});

test('empty bootstrap shell is never a settled screen', (t) => {
  const main = { textContent: '', querySelector: () => null, querySelectorAll: () => [] };
  const oldDocument = globalThis.document;
  const oldLocation = globalThis.location;
  globalThis.document = { querySelector: () => main };
  globalThis.location = { pathname: '/calendar' };
  t.after(() => { if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument; if (oldLocation === undefined) delete globalThis.location; else globalThis.location = oldLocation; });
  assert.equal(screenReady(), false);
  main.querySelectorAll = (selector) => selector.startsWith('h1') ? [{ getBoundingClientRect: () => ({ height: 24 }) }] : [];
  assert.equal(screenReady(), true);
});

// #2480: the large-organisation generator (scripts/perf/large-org-seed.sql). It checks the text of the file and of its
// two automatic callers; it runs no SQL and needs no database.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (name) => fs.readFileSync(new URL(`./perf/${name}`, import.meta.url), 'utf8');
const seed = read('large-org-seed.sql').replace(/^\s*--.*$/gmu, '');
/** The one statement that inserts into a table. */
const insertInto = (table) => {
  const found = seed.split(/;\s*$/mu).filter((sql) => new RegExp(`insert into public\\.${table}\\b`, 'u').test(sql));
  assert.equal(found.length, 1, `expected one insert into ${table}, got ${found.length}`);
  return found[0];
};

for (const [name, count] of [['projects', 500], ['purchases', 5000], ['invoices', 5000], ['timesheet_lines', 20000]]) {
  test(`#2480 the count of ${name} is a parameter that defaults to ${count}`, () => {
    assert.match(seed, new RegExp(`\\\\if :\\{\\?${name}\\}\\s*\\\\else\\s*\\\\set ${name} ${count}\\s*\\\\endif`, 'u'));
  });
}

test('#2480 each generated table takes its number of rows from its parameter', () => {
  assert.match(insertInto('projects'), /generate_series\(1, :projects\)/u);
  assert.match(insertInto('procurements'), /generate_series\(1, :purchases\)/u);
  assert.match(insertInto('sales_invoices'), /generate_series\(1, :invoices\)/u);
  assert.match(insertInto('timesheet_entries'), /generate_series\(1, :timesheet_lines\)/u);
});

test('#2480 a second run removes the old invoices and timesheets before the projects they point to', () => {
  const at = (table) => seed.search(new RegExp(`delete from public\\.${table}\\s`, 'u'));
  for (const table of ['sales_invoices', 'timesheets']) {
    assert.ok(at(table) >= 0, `no delete from ${table}`);
    assert.ok(at(table) < at('projects'), `${table} must go before projects`);
  }
});

test('#2480 the read-budget and limited-server runs keep the data their recorded results were measured on', () => {
  for (const caller of ['check-read-budget.sh', 'limited-server.sh']) {
    const line = read(caller).split('\n').find((text) => text.includes('scripts/perf/large-org-seed.sql'));
    assert.match(line, /-v invoices=0 -v timesheet_lines=0/u, caller);
  }
});

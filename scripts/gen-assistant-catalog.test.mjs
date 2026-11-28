import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normaliseFacts } from './gen-assistant-catalog.mjs';

test('database facts are public and independent of input order', () => {
  const a = { tables: [{ schema: 'public', name: 'b', columns: [{ name: 'z', ordinal: 2 }, { name: 'a', ordinal: 1 }] }, { schema: 'private', name: 'x', columns: [] }, { schema: 'public', name: 'a', columns: [] }], functions: [{ schema: 'public', name: 'z' }, { schema: 'other', name: 'x' }, { schema: 'public', name: 'a' }] };
  const b = { tables: [...a.tables].reverse().map(t => ({ ...t, columns: [...t.columns].reverse() })), functions: [...a.functions].reverse() };
  assert.deepEqual(normaliseFacts(a), normaliseFacts(b));
  assert.deepEqual(normaliseFacts(a).tables.map(t => t.name), ['a', 'b']);
});

import { buildCatalog, renderCatalog } from './lib/assistant-catalog.mjs';
const facts = { tables: [{ name: 'contacts', columns: [{name:'id',udt_name:'uuid',select:true},{name:'email',udt_name:'text',select:true},{name:'org_id',udt_name:'uuid',select:true}] }, {name:'other',columns:[{name:'email',udt_name:'text',select:true}]}], functions: [] };
const contact = { key:'contacts', table:'contacts', description:{en:'Contacts',id:'Kontak'}, aliases:[], include:['id','email','org_id'], sum:[], group:[], money:false, wave:1, allowEmail:true };
test('AC-ACG-001/005/006 deterministic, bilingual, denied columns with legacy exception', () => {
  const catalog = buildCatalog(facts, {entities:[contact], actions:[]});
  assert.equal(renderCatalog(catalog), renderCatalog(buildCatalog(facts, {entities:[contact], actions:[]})));
  assert.deepEqual(catalog.entities[0].columns.map(c=>c.name), ['id','email']);
  assert.throws(() => buildCatalog(facts, {entities:[{...contact,description:{en:'Contacts'}}],actions:[]}), /description/);
  assert.throws(() => buildCatalog(facts, {entities:[{...contact,key:'other',table:'other'}],actions:[]}), /exception/);
  assert.deepEqual(buildCatalog(facts, {entities:[{...contact,key:'other',table:'other',include:['email'],allowEmail:false}],actions:[]}).entities[0].columns, []);
  assert.doesNotMatch(renderCatalog(catalog), /^import (?!type )/m);
});
test('AC-ACG-003 action arguments must exist in executable function', () => {
  const action = {name:'create',kind:'rpc',target:'create_thing',fixed:{},args:[{name:'missing',type:'string',description:{en:'a',id:'b'}}],description:{en:'a',id:'b'}};
  assert.throws(() => buildCatalog({tables:[],functions:[{name:'create_thing',arguments:'p_name text',execute:true}]},{entities:[],actions:[action]}), /argument/);
});

test('AC-ACG-004 rejects action names outside the allowed draft and submit scope', () => {
  const action = { name:'approve_x', kind:'custom', target:'safe', fixed:{}, args:[], description:{en:'Draft',id:'Draf'} };
  assert.throws(() => buildCatalog({tables:[],functions:[]},{entities:[],actions:[action]}), /closed/);
});

test('AC-ACG-030 checks declared JSON payload mappings and remaining arguments', () => {
  const action = { name:'save_draft', kind:'rpc', target:'save_draft', fixed:{}, description:{en:'Save',id:'Simpan'}, args:[
    { name:'workOrder',type:'uuid',description:{en:'Work order',id:'Pekerjaan'} },
    { name:'lines',type:'array',description:{en:'Lines',id:'Baris'} },
    { name:'request',param:'p_request',type:'uuid',description:{en:'Request',id:'Permintaan'} },
  ], payload:[{param:'p_header',from:['workOrder']},{param:'p_lines',from:['lines']}] };
  const db = {tables:[],functions:[{name:'save_draft',arguments:'p_header jsonb, p_lines jsonb, p_request uuid',execute:true}]};
  assert.equal(buildCatalog(db,{entities:[],actions:[action]}).actions.length,1);
  assert.throws(() => buildCatalog(db,{entities:[],actions:[{...action,payload:[{param:'p_header',from:['missing']},{param:'p_lines',from:['lines']}]}]}), /payload|argument/);
  assert.throws(() => buildCatalog({...db,functions:[{...db.functions[0],arguments:'p_header text, p_lines jsonb, p_request uuid'}]},{entities:[],actions:[action]}), /payload|argument/);
  assert.throws(() => buildCatalog({...db,functions:[{...db.functions[0],arguments:'p_header jsonb, p_lines jsonb, p_request text'}]},{entities:[],actions:[action]}), /payload|argument/);
  assert.throws(() => buildCatalog(db,{entities:[],actions:[{...action,payload:{param:'p_header',from:['workOrder']}}]}), /payload/);
});

import { checkClassifications, checkOutput } from './gen-assistant-catalog.mjs';
test('AC-ACG-002 reports unclassified selectable DAL tables and exact fragment line', () => {
  const errors = checkClassifications(['other','contacts'], facts, {entities:[contact],skips:[],recipeSources:[]});
  assert.equal(errors.length, 1);
  assert.match(errors[0], /other/);
  assert.match(errors[0], /"reason"/);
});
test('stale generated output is rejected', () => {
  assert.match(checkOutput('old','new'), /stale/);
  assert.equal(checkOutput('new','new'), undefined);
});

test('fragment schema rejects invalid entity data', () => {
  assert.throws(() => buildCatalog(facts, {entities:[{...contact, aliases:'bad'}], actions:[]}), /aliases/);
  assert.throws(() => buildCatalog(facts, {entities:[{...contact, include:['unknown']}], actions:[]}), /column/);
});

test('AC-ACG-007 matrix contains only generated table keys, tables, columns and money', async () => {
  const generator = await import('./lib/assistant-catalog.mjs');
  assert.equal(typeof generator.renderReadMatrix, 'function');
  const catalog = buildCatalog(facts, { entities: [contact, { key:'recipe', kind:'recipe', table:'', recipe:'stock_on_hand', aliases:[], description:{en:'Stock',id:'Stok'} }], actions: [] });
  assert.deepEqual(JSON.parse(generator.renderReadMatrix(catalog)), [{ key:'contacts', table:'contacts', columns:['id','email'], money:false }]);
});

import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, appendFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const realRoot = new URL('../supabase/functions/agent-chat/', import.meta.url).pathname;
const script = new URL('./gen-assistant-catalog.mjs', import.meta.url).pathname;
function checkCopy(tamper) {
  const dir = mkdtempSync(join(tmpdir(), 'acg-check-'));
  try {
    for (const part of ['catalog', 'catalog.d']) cpSync(join(realRoot, part), join(dir, part), { recursive: true });
    tamper?.(dir);
    return spawnSync(process.execPath, [script, '--check'], { env: { ...process.env, ASSISTANT_CATALOG_ROOT: dir }, encoding: 'utf8' });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('AC-ACG-002 --check passes on the committed catalog', () => {
  const run = checkCopy();
  assert.equal(run.status, 0, run.stderr);
});

test('AC-ACG-002 --check fails on a stale generated file', () => {
  const run = checkCopy(dir => appendFileSync(join(dir, 'catalog/catalog.generated.ts'), '// stale\n'));
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /stale catalog\.generated\.ts/);
});

test('AC-ACG-002 --check fails on an unclassified table', () => {
  const run = checkCopy(dir => {
    const fragDir = join(dir, 'catalog.d');
    const file = readdirSync(fragDir).filter(f => f.endsWith('.json')).find(f => JSON.parse(readFileSync(join(fragDir, f), 'utf8')).skips?.length);
    const part = JSON.parse(readFileSync(join(fragDir, file), 'utf8'));
    part.skips = part.skips.filter(s => s.table !== 'external_project_bindings');
    writeFileSync(join(fragDir, file), JSON.stringify(part, null, 2));
  });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /unclassified external_project_bindings/);
});

test('AC-ACG-002 check:guards runs the assistant catalog check', () => {
  const pkg = JSON.parse(readFileSync(new URL('../pmo-portal/package.json', import.meta.url), 'utf8'));
  assert.match(pkg.scripts['check:assistant-catalog'], /gen-assistant-catalog\.mjs --check/);
  assert.ok(pkg.scripts['check:guards'].trimEnd().endsWith('npm run check:assistant-catalog'));
});

test('AC-ACG-017 the pgTAP read matrix covers every entity of the generated read matrix, and its guard counts them', () => {
  const root = new URL('../supabase/', import.meta.url);
  const matrix = JSON.parse(readFileSync(new URL('functions/agent-chat/catalog/read-matrix.generated.json', root), 'utf8'));
  const sql = readFileSync(new URL('tests/assistant_catalog_read_matrix.test.sql', root), 'utf8');
  const block = sql.slice(sql.indexOf('insert into matrix_entities values'), sql.indexOf('create temporary table matrix_seed_log'));
  const listed = [...block.matchAll(/\('([a-z_0-9]+)','([a-z_0-9]+)','([a-z_0-9]+)','(table|derived|orgs)'\)/g)].map(m => ({ key: m[1], table: m[2] }));
  assert.deepEqual(listed.map(e => e.key), matrix.map(e => e.key), 'every matrix entity, in matrix order');
  assert.deepEqual(listed.map(e => e.table), matrix.map(e => e.table));
  const guards = [...sql.matchAll(/\), (\d+), 'AC-ACG-017 the matrix covers every catalog table entity|\), (\d+), 'AC-ACG-017 every catalog entity has a same-org and an other-org fixture/g)];
  assert.equal(guards.length, 2, 'both denominator guards are present');
  for (const g of guards) assert.equal(Number(g[1] ?? g[2]), matrix.length, 'guard counts the full entity list');
  for (const e of matrix) {
    for (const role of ['Admin']) assert.ok(sql.includes(`AC-ACG-017 ${role} ${e.key} shows the same-org row`), `${e.key}: same-org check`);
  }
});

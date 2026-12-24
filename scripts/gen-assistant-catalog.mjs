// Run `node scripts/gen-assistant-catalog.mjs --write-db` (on a freshly reset local DB), then the no-arg mode, after any migration the catalog reads.
import { execFileSync } from 'node:child_process';
import { writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { buildCatalog, renderCatalog, renderReadMatrix } from './lib/assistant-catalog.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const compare = (a, b) => a.name.localeCompare(b.name) || JSON.stringify(a).localeCompare(JSON.stringify(b));
export function normaliseFacts(raw) {
  return {
    tables: raw.tables.filter(t => t.schema === 'public').map(t => ({ ...t, columns: [...t.columns].sort((a, b) => a.ordinal - b.ordinal || compare(a, b)) })).sort(compare),
    functions: raw.functions.filter(f => f.schema === 'public').sort(compare),
  };
}
export function readDbFacts() {
  const sql = `select json_build_object(
    'tables', coalesce((select json_agg(json_build_object(
      'schema', n.nspname, 'name', c.relname, 'kind', c.relkind,
      'description', obj_description(c.oid, 'pg_class'),
      'primaryKey', coalesce((select json_agg(a.attname order by k.ordinality) from pg_index i cross join lateral unnest(i.indkey) with ordinality k(attnum, ordinality) join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum where i.indrelid = c.oid and i.indisprimary), '[]'::json),
      'columns', coalesce((select json_agg(json_build_object('name', a.attname, 'udt_name', t.typname, 'ordinal', a.attnum, 'description', col_description(c.oid,a.attnum), 'select', has_column_privilege('authenticated', c.oid, a.attnum, 'SELECT')) order by a.attnum) from pg_attribute a join pg_type t on t.oid = a.atttypid where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped), '[]'::json)
    ) order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r','p','v','m')), '[]'::json),
    'functions', coalesce((select json_agg(json_build_object('schema', n.nspname, 'name', p.proname, 'arguments', pg_get_function_arguments(p.oid), 'argumentNames', p.proargnames, 'execute', has_function_privilege('authenticated', p.oid, 'EXECUTE')) order by p.proname, pg_get_function_arguments(p.oid)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'), '[]'::json)
  );`;
  const result = execFileSync('docker', ['exec', '-i', process.env.SUPABASE_DB_CONTAINER || 'supabase_db_pmo-portal', 'psql', '-U', 'postgres', '-d', 'postgres', '-XqAt', '-v', 'ON_ERROR_STOP=1'], { input: `begin read only;\n${sql}\nrollback;\n`, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return normaliseFacts(JSON.parse(result.trim()));
}
// ASSISTANT_CATALOG_ROOT lets the CLI test run --check against a tampered copy; unset in normal use.
const root = process.env.ASSISTANT_CATALOG_ROOT ? pathToFileURL(process.env.ASSISTANT_CATALOG_ROOT.replace(/\/?$/, '/')) : new URL('../supabase/functions/agent-chat/', import.meta.url);
export function readFragments() {
  const dir = new URL('catalog.d/', root);
  const result = {entities:[], actions:[], terms:[], skips:[], recipeSources:[]};
  if (!existsSync(dir)) return result;
  for (const file of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    const part = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
    for (const key of Object.keys(result)) result[key].push(...(part[key] ?? []));
  }
  return result;
}
const reasons = new Set(['erp','sync','settings','files','audit','internal','pii','config']);
export function checkClassifications(names, facts, fragments) {
  const classified = new Set([...(fragments.entities ?? []).map(e => e.table), ...(fragments.recipeSources ?? []).map(e => typeof e === 'string' ? e : e.table), ...(fragments.skips ?? []).map(e => e.table)]);
  const errors = (fragments.skips ?? []).filter(e => !reasons.has(e.reason)).map(e => `invalid skip reason for ${e.table}`);
  for (const name of [...new Set(names)].sort()) {
    const table = facts.tables.find(t => t.name === name);
    if (table?.columns.some(c => c.select) && !classified.has(name)) errors.push(`unclassified ${name}: add ${JSON.stringify({table:name,reason:'internal'})}`);
  }
  return errors;
}
export const checkOutput = (actual, expected) => actual === expected ? undefined : 'stale catalog.generated.ts';
export function readDalTables() {
  const base = fileURLToPath(new URL('../pmo-portal/src/lib/', import.meta.url));
  const names = [];
  function walk(dir) {
    if (!existsSync(dir)) return;
    for (const item of readdirSync(dir, {withFileTypes:true})) {
      const path = join(dir, item.name);
      if (item.isDirectory()) walk(path);
      else if (/\.[jt]sx?$/.test(item.name) && !/\.(test|spec)\./.test(item.name)) {
        const content = readFileSync(path, 'utf8');
        for (const match of content.matchAll(/\.from\('([a-z_0-9]+)'\)/g)) names.push(match[1]);
      }
    }
  }
  walk(join(base, 'db')); walk(join(base, 'repositories'));
  return [...new Set(names)].sort();
}
function selfTest() {
  const facts = {tables:[{name:'probe',columns:[{select:true}]}],functions:[]};
  assert.equal(checkClassifications(['probe'],facts,{}).length,1);
  assert.throws(() => buildCatalog(facts,{entities:[],actions:[{name:'bad',kind:'rpc',target:'delete_probe',fixed:{},args:[],description:{en:'x',id:'x'}}]}),/closed/);
  assert.match(checkOutput('old','new'),/stale/);
  console.log('assistant catalog self-test: three failures detected');
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const factsPath = new URL('catalog/db-facts.generated.json', root);
  const factsText = readFileSync(factsPath, 'utf8');
  const facts = JSON.parse(factsText);
  const fragments = readFragments();
  const outputPath = new URL('catalog/catalog.generated.ts', root);
  const matrixPath = new URL('catalog/read-matrix.generated.json', root);
  const mode = process.argv[2];
  if (mode === '--draft-core') {
    const legacy = JSON.parse(readFileSync(new URL('catalog/legacy-parity.golden.json', root), 'utf8'));
    const entities = legacy.map(e => ({key:e.key,table:e.table,description:{en:'',id:''},aliases:[],include:e.allowedColumns,sum:e.numericColumns,group:e.groupableColumns,...(e.requiredFilter ? {requiredFilter:e.requiredFilter} : {}),...(e.internalFilters.length ? {internalFilters:e.internalFilters} : {}),...(e.featureKey ? {planKey:e.featureKey} : {}),money:e.moneyRead,wave:1,...(e.key === 'contacts' ? {allowEmail:true} : {})}));
    console.log(JSON.stringify({entities}, null, 2));
  } else if (mode === '--draft-skip') {
    const missing = checkClassifications(readDalTables(), facts, fragments).filter(e => e.startsWith('unclassified '));
    const guess = name => /_erp_mirror$/.test(name) ? 'erp' : /^external_/.test(name) ? 'sync' : /(^org_.*_settings$|_settings$)/.test(name) ? 'settings' : /_(files|photos)$/.test(name) ? 'files' : /^(email_|agent_)/.test(name) ? 'internal' : /^(people|person_)/.test(name) ? 'pii' : 'internal';
    console.log(JSON.stringify({skips:missing.map(e => {const table = e.split(' ')[1].slice(0,-1); return {table,reason:guess(table)};})}, null, 2));
  } else if (mode === '--self-test') selfTest();
  else if (mode === '--write-db') {
    writeFileSync(factsPath, JSON.stringify(readDbFacts(), null, 2) + '\n');
    console.log('assistant catalog database facts written');
  } else if (mode === '--check-db') {
    const current = JSON.stringify(readDbFacts(), null, 2) + '\n';
    if (factsText !== current) { const oldLines = factsText.split('\n'), newLines = current.split('\n'); const line = oldLines.findIndex((value, i) => value !== newLines[i]); console.error(`database facts differ at line ${line + 1}:\n- ${oldLines[line] ?? '<end>'}\n+ ${newLines[line] ?? '<end>'}`); process.exitCode = 1; }
    else console.log('assistant catalog database facts match');
  } else if (mode === '--check') {
    try {
      const expected = renderCatalog(buildCatalog(facts, fragments));
      const errors = checkClassifications(readDalTables(), facts, fragments);
      const stale = checkOutput(readFileSync(outputPath,'utf8'), expected);
      if (!existsSync(matrixPath) || readFileSync(matrixPath, 'utf8') !== renderReadMatrix(buildCatalog(facts, fragments))) errors.push('stale read-matrix.generated.json');
      if (stale) errors.push(stale);
      if (errors.length) { errors.forEach(e => console.error(e)); process.exitCode = 1; }
      else console.log('assistant catalog checks pass');
    } catch (e) { console.error(e.message); process.exitCode = 1; }
  } else if (!mode) {
    const catalog = buildCatalog(facts, fragments);
    writeFileSync(outputPath, renderCatalog(catalog));
    writeFileSync(matrixPath, renderReadMatrix(catalog));
  }
  else { console.error(`unknown option ${mode}`); process.exitCode = 2; }
}

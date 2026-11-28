import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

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
  const result = execFileSync('docker', ['exec', '-i', 'supabase_db_pmo-portal', 'psql', '-U', 'postgres', '-d', 'postgres', '-XqAt', '-v', 'ON_ERROR_STOP=1'], { input: `begin read only;\n${sql}\nrollback;\n`, encoding: 'utf8' });
  return normaliseFacts(JSON.parse(result.trim()));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL('../supabase/functions/agent-chat/catalog/db-facts.generated.json', import.meta.url), JSON.stringify(readDbFacts(), null, 2) + '\n');
}

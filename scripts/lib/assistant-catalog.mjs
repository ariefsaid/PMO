import { createHash } from 'node:crypto';
import { CLOSED_ACTION_PATTERNS, GLOBAL_DENY_COLUMN, MAX_DESC, checkActionTarget } from '../../supabase/functions/agent-chat/catalog/rules.ts';
import { ADMIN_RPCS, LOAD_RPCS, OPERATOR_ORG_RPCS } from '../pmo.mjs';

// AC-ACG-014: retain the legacy business contact column, and no other email exception.
const EMAIL_PARITY_ENTITIES = new Map([['contacts', 'contacts']]);
const numericTypes = new Set(['numeric','int2','int4','int8','float4','float8']);
const catalogType = (t) => numericTypes.has(t) ? 'number' : ({ bool:'boolean', date:'date', timestamp:'timestamp', timestamptz:'timestamp', uuid:'uuid', json:'json', jsonb:'json' }[t] ?? 'text');
export function checkDescription(description, label) {
  for (const lang of ['en','id']) if (typeof description?.[lang] !== 'string' || !description[lang].trim() || description[lang].length > MAX_DESC) throw new Error(`${label}: invalid ${lang} description`);
}
export function checkActionAgainstFacts(action, facts) {
  if (action.kind !== 'rpc') return;
  if (action.payload != null && !Array.isArray(action.payload)) throw new Error(`${action.name}: invalid payload`);
  const payloads = action.payload ?? [];
  const declared = new Set(action.args.map(arg => arg.name));
  const payloadArgs = new Set();
  const payloadParams = new Set();
  for (const payload of payloads) {
    if (!payload || typeof payload.param !== 'string' || !Array.isArray(payload.from) || !payload.from.length || payloadParams.has(payload.param)) throw new Error(`${action.name}: invalid payload`);
    payloadParams.add(payload.param);
    for (const name of payload.from) {
      if (!declared.has(name) || payloadArgs.has(name)) throw new Error(`${action.name}: invalid payload argument ${name}`);
      payloadArgs.add(name);
    }
  }
  const candidates = facts.functions.filter(f => f.name === action.target && f.execute);
  if (!candidates.length) throw new Error(`missing or inaccessible function ${action.target}`);
  const matches = candidates.some(f => {
    const args = f.arguments.split(/,\s*(?![^()]*\))/).map(s => s.trim().match(/^(?:IN\s+)?(\w+)\s+([\w\[\]]+)/i)).filter(Boolean);
    return [...action.args.filter(a => !payloadArgs.has(a.name)).map(a => [a.param ?? a.name, a.type]), ...payloads.map(p => [p.param, 'object']), ...Object.keys(action.fixed ?? {}).map(k => [k, null])].every(([name, type]) => {
      const item = args.find(a => a[1] === name);
      if (!item) return false;
      if (!type) return true;
      const sql = item[2].toLowerCase();
      return ({ string:['text','varchar','character'], uuid:['uuid'], date:['date'], number:['numeric','decimal','real','double','float8','float4'], integer:['integer','bigint','smallint','int','int4','int8'], boolean:['boolean','bool'], array:['json','jsonb','text[]','uuid[]'], object:['json','jsonb'] }[type] ?? []).includes(sql);
    });
  });
  if (!matches) throw new Error(`function ${action.target}: argument name or type mismatch`);
}
export function buildCatalog(facts, fragments, guide = []) {
  const entities = (fragments.entities ?? []).map(entity => {
    checkDescription(entity.description, entity.key);
    if (typeof entity.key !== 'string' || !entity.key || typeof entity.table !== 'string') throw new Error('entity key and table required');
    if (!Array.isArray(entity.aliases) || entity.aliases.some(a => typeof a !== 'string')) throw new Error(`${entity.key}: invalid aliases`);
    for (const key of ['include','sum','group','hidden']) if (entity[key] != null && (!Array.isArray(entity[key]) || entity[key].some(c => typeof c !== 'string'))) throw new Error(`${entity.key}: invalid ${key}`);
    if (entity.allowEmail && EMAIL_PARITY_ENTITIES.get(entity.key) !== entity.table) throw new Error(`${entity.key}: email exception not permitted`);
    const table = facts.tables.find(t => t.name === entity.table);
    if (!table && entity.kind !== 'recipe') throw new Error(`missing table ${entity.table}`);
    const include = entity.include ?? entity.columns?.include;
    if (include) for (const name of include) if (!table?.columns.some(c => c.name === name && c.select)) throw new Error(`${entity.key}: missing or inaccessible column ${name}`);
    const columns = (table?.columns ?? []).filter(c => c.select && (!include || include.includes(c.name)) && !(entity.hidden ?? []).includes(c.name) && (!GLOBAL_DENY_COLUMN.test(c.name) || (entity.allowEmail && c.name === 'email'))).map(c => ({ name:c.name, type:catalogType(c.udt_name), numeric:numericTypes.has(c.udt_name) && (entity.sum ?? []).includes(c.name), groupable:(entity.group ?? []).includes(c.name) }));
    return { key:entity.key, kind:entity.kind ?? 'table', table:entity.table, ...(entity.recipe ? {recipe:entity.recipe} : {}), description:entity.description, aliases:entity.aliases ?? [], columns, ...(entity.group === null ? { groupUnrestricted:true } : {}), ...(entity.requiredFilter ? {requiredFilter:entity.requiredFilter} : {}), ...(entity.internalFilters?.length ? {internalFilters:entity.internalFilters} : {}), ...(entity.planKey ? {planKey:entity.planKey} : {}), ...(entity.readRoles ? {readRoles:entity.readRoles} : {}), money:entity.money ?? false, wave:entity.wave ?? 1, ...(entity.link ? {link:entity.link} : {}) };
  }).sort((a,b) => a.key.localeCompare(b.key));
  const actions = (fragments.actions ?? []).map(action => {
    checkDescription(action.description, action.name);
    if (typeof action.name !== 'string' || CLOSED_ACTION_PATTERNS.some(pattern => pattern.test(action.name))) throw new Error(`closed action name: ${action.name}`);
    for (const arg of action.args ?? []) checkDescription(arg.description, `${action.name}.${arg.name}`);
    const error = checkActionTarget(action, [...ADMIN_RPCS, ...LOAD_RPCS, ...OPERATOR_ORG_RPCS]);
    if (error) throw new Error(error);
    checkActionAgainstFacts(action, facts);
    return action;
  }).sort((a,b) => a.name.localeCompare(b.name));
  const data = { entities, actions, terms:fragments.terms ?? [] };
  return { version:createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0,12), ...data };
}
export function renderCatalog(catalog) {
  return `// Generated by scripts/gen-assistant-catalog.mjs; do not edit.\nimport type { Catalog } from './types.ts';\n\nexport const CATALOG: Catalog = ${JSON.stringify(catalog, null, 2)} as const;\n`;
}
export function renderReadMatrix(catalog) {
  return JSON.stringify(catalog.entities.filter(e => e.kind === 'table').map(e => ({key:e.key, table:e.table, columns:e.columns.map(c => c.name), money:e.money})), null, 2) + '\n';
}

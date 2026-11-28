import { AGENT_READ_ENTITIES, AGENT_MONEY_READ_ENTITIES } from '../supabase/functions/agent-chat/readEntities.ts';
import { resolveAgentEntity } from '../supabase/functions/agent-chat/entityCatalog.ts';
import { ENTITY_FEATURE_KEYS } from '../supabase/functions/agent-chat/featureSwitches.ts';
import { AGENT_MONEY_READ_ROLES } from '../pmo-portal/src/auth/agentRoles.ts';

const entries = AGENT_READ_ENTITIES.map((key) => {
  const entry = resolveAgentEntity(key);
  if (!entry) throw new Error(`Unknown legacy entity: ${key}`);
  return {
    key, table: entry.table,
    allowedColumns: [...entry.allowedColumns].sort(),
    numericColumns: [...entry.numericColumns].sort(),
    groupableColumns: entry.groupableColumns ? [...entry.groupableColumns].sort() : null,
    requiredFilter: entry.requiredFilter ?? null,
    internalFilters: entry.internalFilters ?? [],
    featureKey: ENTITY_FEATURE_KEYS[key] ?? null,
    moneyRead: AGENT_MONEY_READ_ENTITIES.has(key),
    moneyRoles: AGENT_MONEY_READ_ROLES,
  };
});
await Deno.writeTextFile('supabase/functions/agent-chat/catalog/legacy-parity.golden.json', JSON.stringify(entries, null, 2) + '\n');

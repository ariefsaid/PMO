import { describe, expect, it } from 'vitest';
import { CATALOG } from '../../../../supabase/functions/agent-chat/catalog/catalog.generated';
import golden from '../../../../supabase/functions/agent-chat/catalog/legacy-parity.golden.json';
import { AGENT_MONEY_READ_ROLES } from '../../auth/agentRoles';

describe('AC-ACG-014 legacy catalog parity', () => {
  it('retains every entity and its read rules', () => {
    // T1.7 adds the spec section 7 record types, so the catalog holds more table entities than the legacy 28;
    // this proof still covers every legacy entity and its read rules cell by cell.
    expect(CATALOG.entities.filter((entity) => entity.kind === 'table').length).toBeGreaterThanOrEqual(golden.length);
    for (const expected of golden) {
      const entity = CATALOG.entities.find((item) => item.key === expected.key);
      expect(entity, expected.key).toBeDefined();
      if (!entity) throw new Error(`missing ${expected.key}`);
      expect({
        table: entity.table,
        allowedColumns: entity.columns.map((c) => c.name).sort(),
        numericColumns: entity.columns.filter((c) => c.numeric).map((c) => c.name).sort(),
        groupableColumns: entity.groupUnrestricted ? null : entity.columns.filter((c) => c.groupable).map((c) => c.name).sort(),
        requiredFilter: entity.requiredFilter ?? null,
        internalFilters: entity.internalFilters ?? [],
        featureKey: entity.planKey ?? null,
        moneyRead: entity.money,
        moneyRoles: AGENT_MONEY_READ_ROLES,
      }, expected.key).toEqual({
        table: expected.table, allowedColumns: expected.allowedColumns, numericColumns: expected.numericColumns,
        groupableColumns: expected.groupableColumns, requiredFilter: expected.requiredFilter,
        internalFilters: expected.internalFilters, featureKey: expected.featureKey,
        moneyRead: expected.moneyRead, moneyRoles: expected.moneyRoles,
      });
    }
  });
});

it('AC-ACG-019 resolves current catalog entries at runtime', async () => {
  const { resolveAgentEntity } = await import('../../../../supabase/functions/agent-chat/entityCatalog');
  const { AGENT_READ_ENTITIES } = await import('../../../../supabase/functions/agent-chat/readEntities');
  const extra = { ...CATALOG.entities[0], key: 'catalog_runtime_probe' };
  CATALOG.entities.push(extra);
  try {
    expect(resolveAgentEntity(extra.key)?.table).toBe(extra.table);
    expect(AGENT_READ_ENTITIES).toEqual(expect.arrayContaining(golden.map((entity) => entity.key)));
  } finally {
    CATALOG.entities.pop();
  }
});

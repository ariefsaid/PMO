import type { AgentAction, DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';
import { runRead } from './actions.ts';
import { QUERY_ENTITY_SCHEMA } from './schema.ts';
import { CATALOG } from './catalog/catalog.generated.ts';
import { runRecipe } from './catalog/recipes.ts';
import { findCatalog } from './catalog/search.ts';
import { entityVisible } from './catalog/visible.ts';

export function suggestEntities(query: string, ctx: DeputyContext): string[] {
  const reply = findCatalog({ query, kind: 'record', limit: 3, lang: ctx.language ?? 'en' }, { role: ctx.role ?? null, switches: ctx.featureSwitches });
  return reply.results.filter((result) => result.kind === 'record').map((result) => result.key);
}

export const readAction: AgentAction = {
  name: 'read',
  description: 'Read caller-visible records.',
  inputSchema: {
    ...QUERY_ENTITY_SCHEMA,
    properties: { ...QUERY_ENTITY_SCHEMA.properties, entity: { type: 'string', maxLength: 64 } },
  },
  surfaces: ['agent'],
  confirm: false,
  run: async (input: unknown, ctx: DeputyContext) => {
    const key = (input as { entity?: unknown })?.entity;
    if (typeof key !== 'string' || key.length > 64) return { error: 'invalid entity' };
    const entity = CATALOG.entities.find((item) => item.key === key);
    if (!entity || !entityVisible(entity, { role: ctx.role ?? null, switches: ctx.featureSwitches })) {
      return { error: `unknown entity: ${key}`, suggestions: suggestEntities(key, ctx) };
    }
    if (entity.kind === 'recipe' && entity.recipe) return runRecipe(entity.recipe, input, ctx);
    const result = await runRead(input, ctx);
    if ('error' in result && result.error.startsWith('unknown entity:')) {
      return { ...result, suggestions: suggestEntities(key, ctx) };
    }
    return result;
  },
};

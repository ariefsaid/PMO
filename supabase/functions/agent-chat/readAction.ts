import type { AgentAction, DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';
import { runRead } from './actions.ts';
import { QUERY_ENTITY_SCHEMA } from './schema.ts';
import { CATALOG } from './catalog/catalog.generated.ts';
import { runRecipe } from './catalog/recipes.ts';

export function suggestEntities(_query: string): string[] { return []; }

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
    const entity = CATALOG.entities.find((item) => item.key === (input as { entity?: string })?.entity && item.kind === 'recipe');
    if (entity?.recipe) return runRecipe(entity.recipe, input, ctx);
    const result = await runRead(input, ctx);
    if ('error' in result && result.error.startsWith('unknown entity:')) {
      return { ...result, suggestions: suggestEntities((input as { entity: string }).entity) };
    }
    return result;
  },
};

/**
 * The `find` tool (FR-ACG-011..015, AC-ACG-012/013/032/033).
 *
 * Read-only, no confirmation, no database call: it answers from the generated catalog and guide index
 * in the function's own process, filtered to what this caller may see. Slice S2 registers it in no
 * tool set — S5 offers it (`both`/`new` modes) — so this module exports the action and nothing more.
 */
import type { AgentAction, DeputyContext } from '../../../../pmo-portal/src/lib/agent/runtime/port.ts';
import type { Lang } from './types.ts';
import { findCatalog, type FindSource } from './search.ts';
import type { ResultKind } from './findTypes.ts';

/** FR-ACG-011: the model's query is short; anything longer is cut rather than refused. */
export const MAX_QUERY_CHARS = 200;

export interface FindInput {
  query?: unknown;
  kind?: unknown;
  limit?: unknown;
}

const KINDS: readonly ResultKind[] = ['record', 'action', 'guide'];
const KIND_LABEL: Record<string, string> = {
  record: 'record (a type you can read)',
  action: 'action (a change you can prepare)',
  guide: 'guide (a page that explains how to do it)',
};

/**
 * Run one search for a request. Kept as a named export so later slices (the `read` suggestions of
 * FR-ACG-021, the prompt's common keys) reuse the exact same visibility and ranking.
 */
export function runFind(input: unknown, ctx: DeputyContext, source?: FindSource) {
  const parsed = (typeof input === 'object' && input !== null ? input : {}) as FindInput;
  const query = typeof parsed.query === 'string' ? parsed.query.trim().slice(0, MAX_QUERY_CHARS) : '';
  const kind = typeof parsed.kind === 'string' && KINDS.includes(parsed.kind as ResultKind) ? (parsed.kind as ResultKind) : undefined;
  const limit = typeof parsed.limit === 'number' && Number.isFinite(parsed.limit) ? Math.trunc(parsed.limit) : undefined;
  const lang: Lang = ctx.language === 'id' ? 'id' : 'en';
  return findCatalog(
    { query, lang, ...(kind ? { kind } : {}), ...(limit !== undefined ? { limit } : {}) },
    { role: ctx.role ?? null, switches: ctx.featureSwitches ?? null },
    source,
  );
}

export const findAction: AgentAction = {
  name: 'find',
  description:
    'Search the catalog for record types, actions and guide pages. Call this first when you are not sure ' +
    'which record type or action fits, or when the user asks how to do something (use kind "guide"). ' +
    'It returns keys, descriptions, action arguments and guide excerpts, already filtered to what this ' +
    'user may see. It reads no data.',
  inputSchema: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        minLength: 1,
        maxLength: MAX_QUERY_CHARS,
        description: "The user's words, in their language (for example \"material request\" or \"how do I log hours\").",
      },
      kind: {
        type: 'string',
        enum: [...KINDS],
        description: `Narrow what to search: ${KINDS.map((k) => KIND_LABEL[k]).join('; ')}.`,
      },
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: 8,
        description: 'How many results to return (default 5, maximum 8).',
      },
    },
    required: ['query'],
    additionalProperties: false,
  },
  confirm: false,
  run: (input: unknown, ctx: DeputyContext) => Promise.resolve(runFind(input, ctx)),
};

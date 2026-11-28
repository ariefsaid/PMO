/**
 * The assistant's tool-set mode (FR-ACG-080, AC-ACG-038): `legacy` offers today's tools, `both` offers
 * today's plus `find`/`read`/`act`, `new` offers only the catalog tools. The mode is a server-side
 * setting read at request time, so it changes without a code release and the old tools can be restored
 * if a regression shows after the cutover. The default is `legacy` until PR-D flips it.
 */
export type ToolMode = 'legacy' | 'both' | 'new';

/** The Deno env var that holds the mode (recorded in docs/environments.md). */
export const TOOL_MODE_ENV = 'AGENT_TOOL_MODE';

/** The default for an unset or unrecognised value: today's behaviour. */
export const DEFAULT_TOOL_MODE: ToolMode = 'legacy';

export function parseToolMode(raw: string | null | undefined): ToolMode {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return value === 'both' || value === 'new' ? value : DEFAULT_TOOL_MODE;
}

interface DenoEnvLike { env: { get(key: string): string | undefined } }

/** Read the mode now (per request, never at module load). A Deno-less context (Vitest) is `legacy`. */
export function readToolMode(): ToolMode {
  const deno = (globalThis as { Deno?: DenoEnvLike }).Deno;
  return parseToolMode(deno?.env.get(TOOL_MODE_ENV));
}

/** The mode for one request: the one the handler already resolved (`deps.toolMode`), else the setting now. */
export const modeOf = (deps: { toolMode?: ToolMode }): ToolMode => deps.toolMode ?? readToolMode();

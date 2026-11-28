/**
 * The assistant tool-set mode (FR-ACG-080): `legacy` (the per-feature tools), `both` (legacy + `find`,
 * `read`, `act`) or `new` (the catalog tools). A server-side setting read at REQUEST time, so flipping it
 * needs a function secret change and no code release; anything unrecognised is `legacy`, the safe side.
 * Pure apart from the one env read; no Deno global is required (Vitest/Node import boundary).
 */
export type AssistantMode = 'legacy' | 'both' | 'new';

/** The function secret that selects the mode (recorded in docs/environments.md). */
export const ASSISTANT_MODE_ENV = 'AGENT_ASSISTANT_TOOLS';

export function parseAssistantMode(raw: string | null | undefined): AssistantMode {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return v === 'both' || v === 'new' ? v : 'legacy';
}

interface DenoEnvLike { env: { get(key: string): string | undefined } }

/** Read the setting now. No Deno global (tests under Node) means `legacy`. */
export function assistantModeFromEnv(): AssistantMode {
  const deno = (globalThis as { Deno?: DenoEnvLike }).Deno;
  return parseAssistantMode(deno?.env.get(ASSISTANT_MODE_ENV));
}

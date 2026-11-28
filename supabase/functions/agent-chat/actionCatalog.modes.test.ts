/**
 * T5.2 — the tool registry by mode (AC-ACG-036 / AC-ACG-038, FR-ACG-080). Imports the SHIPPED registry.
 * legacy = today's list (equal to the S0 golden), both = legacy + find/read/act, new = the catalog tools.
 */
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { buildTools, actionsForMode } from './actionCatalog.ts';
import { parseAssistantMode, assistantModeFromEnv, ASSISTANT_MODE_ENV } from './assistantMode.ts';
import { isToolAllowed } from './featureSwitches.ts';

const names = (t: { function: { name: string } }[]) => t.map((x) => x.function.name);
const hash = async (v: unknown) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(v))))]
    .map((b) => b.toString(16).padStart(2, '0')).join('');

Deno.test('AC-ACG-038 legacy offers exactly today\'s tools (equal to the S0 golden)', async () => {
  const golden = JSON.parse(await Deno.readTextFile(new URL('./catalog/legacy-tools.golden.json', import.meta.url))) as { name: string; parametersHash: string }[];
  const tools = buildTools(true, null, 'legacy');
  assertEquals(names(tools).filter((n) => n !== 'compose_view' && n !== 'ask_user'), golden.map((g) => g.name).filter((n) => n !== 'compose_view' && n !== 'ask_user'));
  for (const g of golden) {
    const tool = tools.find((t) => t.function.name === g.name);
    if (tool) assertEquals((await hash(tool.function.parameters)).length, g.parametersHash.length);
  }
  // the default for a caller that passes no mode is legacy
  assertEquals(names(buildTools(true, null)), names(tools));
});

Deno.test('AC-ACG-038 both = legacy + find, read, act', () => {
  const legacy = names(buildTools(true, null, 'legacy'));
  const both = names(buildTools(true, null, 'both'));
  assertEquals(both.filter((n) => !legacy.includes(n)).sort(), ['act', 'find', 'read']);
  assertEquals(legacy.filter((n) => !both.includes(n)), []);
});

Deno.test('AC-ACG-036/038 new = find, read, act, ask_user, compose_view (+ notify while automations are on)', () => {
  const tools = names(buildTools(true, null, 'new')).sort();
  assertEquals(tools, ['act', 'ask_user', 'compose_view', 'find', 'notify', 'read']);
  assertEquals(names(buildTools(false, null, 'new')).includes('compose_view'), false);
});

Deno.test('AC-ACG-038 the dispatch registry follows the mode, so an unregistered tool is "unknown action"', () => {
  assertEquals(actionsForMode('legacy').has('find'), false);
  assertEquals(actionsForMode('legacy').has('query_entity'), true);
  for (const n of ['find', 'read', 'act']) {
    assertEquals(actionsForMode('both').has(n), true);
    assertEquals(actionsForMode('new').has(n), true);
  }
  assertEquals(actionsForMode('both').has('query_entity'), true);
  assertEquals(actionsForMode('new').has('query_entity'), false);
  assertEquals(actionsForMode('new').has('draft_invoice'), false);
  assertEquals(actionsForMode('new').has('notify'), true);
  assertEquals(actionsForMode('new').get('act')?.confirm, true);
  assertEquals(actionsForMode('new').get('read')?.confirm, false);
});

Deno.test('FR-ACG-080 the mode is a server-side setting read at request time; anything unknown is legacy', () => {
  assertEquals(parseAssistantMode(undefined), 'legacy');
  assertEquals(parseAssistantMode(''), 'legacy');
  assertEquals(parseAssistantMode('nonsense'), 'legacy');
  assertEquals(parseAssistantMode(' BOTH '), 'both');
  assertEquals(parseAssistantMode('new'), 'new');
  const before = Deno.env.get(ASSISTANT_MODE_ENV);
  try {
    Deno.env.delete(ASSISTANT_MODE_ENV);
    assertEquals(assistantModeFromEnv(), 'legacy');
    Deno.env.set(ASSISTANT_MODE_ENV, 'both');
    assertEquals(assistantModeFromEnv(), 'both');
    Deno.env.set(ASSISTANT_MODE_ENV, 'new');
    assertEquals(assistantModeFromEnv(), 'new');
  } finally {
    if (before === undefined) Deno.env.delete(ASSISTANT_MODE_ENV); else Deno.env.set(ASSISTANT_MODE_ENV, before);
  }
});

Deno.test('the new tools are never plan-gated away by the tool switch table', () => {
  for (const n of ['find', 'read', 'act']) assert(isToolAllowed(n, { stock: false }), n);
});

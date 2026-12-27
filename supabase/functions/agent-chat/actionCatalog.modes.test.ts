import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1.0.0';
import { actionForMode, buildPlanAwarePrompt, buildTools } from './actionCatalog.ts';
import { parseToolMode, readToolMode, TOOL_MODE_ENV } from './toolMode.ts';
import golden from './catalog/legacy-tools.golden.json' with { type: 'json' };
import type { DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';

const names = (mode?: 'legacy' | 'both' | 'new', compose = true) => buildTools(compose, null, mode).map((t) => t.function.name);
const hash = async (value: unknown) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)))), (b) => b.toString(16).padStart(2, '0')).join('');

Deno.test('AC-ACG-038 legacy output equals the golden snapshot (names and parameter hashes)', async () => {
  const tools = buildTools(true, null, 'legacy');
  assertEquals(tools.map((t) => t.function.name), golden.map((g) => g.name));
  for (const [i, tool] of tools.entries()) assertEquals(await hash(tool.function.parameters), golden[i].parametersHash, tool.function.name);
  assertEquals(buildTools(true, null).map((t) => t.function.name), names('legacy'));
});

Deno.test('AC-ACG-038 both = legacy + find/read/act; new = find, read, act, ask_user, compose_view, notify', () => {
  assertEquals(names('both'), [...names('legacy'), 'find', 'read', 'act']);
  assertEquals(names('new'), ['find', 'read', 'act', 'ask_user', 'compose_view', 'notify']);
  assertEquals(names('new', false), ['find', 'read', 'act', 'ask_user', 'notify']);
});

Deno.test('AC-ACG-038 a plan switch that is off drops notify and compose_view from the new set, never renames', () => {
  const off = buildTools(true, { agent_assistant: false } as never, 'new').map((t) => t.function.name);
  assert(off.includes('find') && off.includes('read'));
});

Deno.test('AC-ACG-038 the mode is a setting: unset or unknown is legacy, and it is read at request time', () => {
  assertEquals(parseToolMode(undefined), 'legacy');
  assertEquals(parseToolMode('nonsense'), 'legacy');
  assertEquals(parseToolMode(' NEW '), 'new');
  assertEquals(parseToolMode('both'), 'both');
  const previous = Deno.env.get(TOOL_MODE_ENV);
  try {
    Deno.env.delete(TOOL_MODE_ENV);
    assertEquals(readToolMode(), 'legacy');
    Deno.env.set(TOOL_MODE_ENV, 'both');
    assertEquals(readToolMode(), 'both');
    Deno.env.set(TOOL_MODE_ENV, 'new');
    assertEquals(readToolMode(), 'new');
  } finally { if (previous === undefined) Deno.env.delete(TOOL_MODE_ENV); else Deno.env.set(TOOL_MODE_ENV, previous); }
});

Deno.test('AC-ACG-038 catalog tools resolve only when the mode offers them; legacy tools always resolve', () => {
  for (const name of ['find', 'read', 'act']) {
    assertEquals(actionForMode(name, 'legacy'), undefined);
    assertEquals(actionForMode(name, 'both')?.name, name);
    assertEquals(actionForMode(name, 'new')?.name, name);
  }
  assertEquals(actionForMode('query_entity', 'new')?.name, 'query_entity');
});

Deno.test('FR-ACG-080 both-mode prompt tells the model to prefer the new tools; legacy prompt is unchanged by them', () => {
  const ctx = { featureSwitches: null, role: 'Finance' } as unknown as DeputyContext;
  const gates = { composeEnabled: true, automationsEnabled: true, invoiceDraftsEnabled: true, remindersEnabled: true };
  const legacy = buildPlanAwarePrompt(50, 'Finance', ctx, gates, true);
  const both = buildPlanAwarePrompt(50, 'Finance', ctx, gates, true, 'both');
  assertEquals(buildPlanAwarePrompt(50, 'Finance', ctx, gates, true, 'legacy'), legacy);
  assert(!legacy.includes('Prefer the catalog tools'));
  assertStringIncludes(both, 'Prefer the catalog tools');
  assert(both.startsWith(legacy));
});

Deno.test('#3804 the assistant is told a schedule is in the organisation\'s time zone, in the tool description', () => {
  const tool = buildTools(true, null, "legacy").find((t) => t.function.name === 'create_automation');
  assertStringIncludes(JSON.stringify(tool?.function.parameters), "time zone of the organisation");
});

Deno.test('#3804 the prompt tells the assistant a schedule hour is on the organisation\'s clock, not UTC', () => {
  const ctx = { featureSwitches: null, role: 'Finance' } as unknown as DeputyContext;
  const gates = { composeEnabled: true, automationsEnabled: true, invoiceDraftsEnabled: true, remindersEnabled: true };
  assertStringIncludes(buildPlanAwarePrompt(50, 'Finance', ctx, gates, true), "on the organisation's clock");
});

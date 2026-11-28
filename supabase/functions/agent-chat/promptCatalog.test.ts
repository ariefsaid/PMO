import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1.0.0';
import { buildPlanAwarePrompt, buildTools } from './actionCatalog.ts';
import { buildCatalogSystemPrompt, commonKeysFor, COMMON_KEYS } from './promptCatalog.ts';
import { CATALOG } from './catalog/catalog.generated.ts';
import { HELP_CORPUS } from './helpCorpus.ts';
import type { CatalogEntity } from './catalog/types.ts';
import type { DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';

const GATES = { composeEnabled: true, automationsEnabled: true, invoiceDraftsEnabled: true, remindersEnabled: true };
const ctx = (extra: Partial<DeputyContext> = {}) => ({ featureSwitches: null, role: 'Finance', ...extra }) as unknown as DeputyContext;
const prompt = (c: DeputyContext = ctx(), role: string | null = 'Finance') => buildPlanAwarePrompt(50, role, c, GATES, true, 'new');
const toolsJson = () => JSON.stringify(buildTools(true, null, 'new'));

Deno.test('AC-ACG-036 Finance with every module on: tool definitions plus prompt stay within 12,000 characters (NFR-ACG-001)', () => {
  const total = toolsJson().length + prompt().length;
  assert(total <= 12_000, `fixed context is ${total} characters`);
});

Deno.test('AC-ACG-037 adding 100 fixture entities leaves the prompt and tool definitions byte-identical', () => {
  const before = { prompt: prompt(), tools: toolsJson() };
  const fixtures = Array.from({ length: 100 }, (_, i): CatalogEntity => ({
    key: `fixture_${i}`, kind: 'table', table: `fixture_${i}`, description: { en: `Fixture ${i}`, id: `Fixture ${i}` },
    aliases: [], columns: [], money: false, wave: 1,
  }));
  CATALOG.entities.push(...fixtures);
  try {
    assertEquals(prompt(), before.prompt);
    assertEquals(toolsJson(), before.tools);
  } finally { CATALOG.entities.splice(CATALOG.entities.length - 100, 100); }
});

Deno.test('AC-ACG-035 the prompt carries no help text, no HELP_CORPUS and no glossary block', () => {
  const text = prompt();
  assert(!/HELP_CORPUS|glossary/i.test(text));
  const sample = HELP_CORPUS.split('\n').map((l) => l.trim()).filter((l) => l.length > 40).slice(0, 25);
  assert(sample.length > 0);
  for (const line of sample) assert(!text.includes(line), `help text leaked: ${line.slice(0, 50)}`);
});

Deno.test('T5.1 the tool index is at most five lines and names only registered tools', () => {
  const section = prompt().split('## Tools\n\n')[1].split('\n\n')[0].split('\n');
  assert(section.length <= 5, `${section.length} index lines`);
  const noAct = buildCatalogSystemPrompt({ role: 'Finance', lang: 'en', offered: new Set(['find', 'read']), unavailableFeatures: [], rowCap: 50, commonKeys: [] });
  assert(!noAct.includes('- act —') && !noAct.includes('- ask_user —'));
});

Deno.test('T5.1 skills: find-first, read-after-find, act, table-not-markdown, ask-user, and the hard rules survive', () => {
  const text = prompt();
  for (const s of ['find-first', 'read-after-find', '- act:', 'table-not-markdown', 'ask-user']) assertStringIncludes(text, s);
  assertStringIncludes(text, 'never claim a change before the tool result says so');
  assertStringIncludes(text, 'kind `guide`');
  for (let n = 1; n <= 11; n++) assertStringIncludes(text, `\n${n}. `);
  assertStringIncludes(text, 'Read with `read`; change data only with `act`');
  assert(!text.includes('query_entity'));
});

Deno.test('T5.1 the language line follows the caller, and the role is named only when known', () => {
  assertStringIncludes(prompt(ctx({ language: 'id' })), 'Answer in Bahasa Indonesia.');
  assertStringIncludes(prompt(ctx({ language: 'en' })), 'Answer in English.');
  assertStringIncludes(prompt(ctx({ language: 'fr' as never })), 'Answer in English.');
  assertStringIncludes(prompt(), "The current user's role is Finance.");
  assert(!prompt(ctx(), null).includes("current user's role"));
});

Deno.test('T5.1 common keys are filtered by visibility; a plan-off type is not named', () => {
  assertEquals(commonKeysFor({ role: 'Finance', switches: null }).every((k) => COMMON_KEYS.includes(k)), true);
  const on = commonKeysFor({ role: 'Finance', switches: null });
  assert(on.includes('projects') && on.includes('tasks'));
  const stock = CATALOG.entities.find((e) => e.key === 'stock_items');
  if (stock?.planKey) {
    assert(on.includes('stock_items'));
    assert(!commonKeysFor({ role: 'Finance', switches: { [stock.planKey]: false } }).includes('stock_items'));
    assert(!prompt(ctx({ featureSwitches: { [stock.planKey]: false } as never })).includes('stock_items'));
  }
  assertStringIncludes(prompt(), on.join(', '));
});

Deno.test('T5.1 a feature that is off gets the not-on-plan paragraph', () => {
  const text = buildCatalogSystemPrompt({ role: 'Finance', lang: 'en', offered: new Set(['find']), unavailableFeatures: ['Stock'], rowCap: 50, commonKeys: [] });
  assertStringIncludes(text, "Not on this organisation's plan");
  assertStringIncludes(text, 'Stock');
  assert(!prompt().includes("Not on this organisation's plan"));
});

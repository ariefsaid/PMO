// Prints the fixed per-round context (tool definitions + system prompt) for one role. Usage:
//   deno run -A --no-lock --config supabase/functions/agent-chat/deno.json scripts/measure-assistant-context.ts [Role]
import { buildTools, buildPlanAwarePrompt } from '../supabase/functions/agent-chat/actionCatalog.ts';
const role = Deno.args[0] ?? 'Finance';
const gates = { composeEnabled: true, automationsEnabled: true, invoiceDraftsEnabled: true, remindersEnabled: true };
const tools = buildTools(true, null);
const prompt = buildPlanAwarePrompt(50, role, { featureSwitches: null } as never, gates, true);
const toolsChars = JSON.stringify(tools).length;
console.log(JSON.stringify({ role, tools: tools.map((t) => t.function.name), toolsChars, promptChars: prompt.length,
  totalChars: toolsChars + prompt.length, approxTokens: Math.round((toolsChars + prompt.length) / 4) }));

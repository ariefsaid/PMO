// Prints the fixed per-round context (tool definitions + system prompt) for one role and tool-set mode.
// Usage (from supabase/functions/agent-chat):
//   deno run -A --no-lock --config deno.json ../../../scripts/measure-assistant-context.ts [Role] [legacy|both|new]
// NFR-ACG-001: `new` mode must stay at or under 12,000 characters (tools + prompt) for Finance, all modules on.
import { buildTools, buildPlanAwarePrompt } from '../supabase/functions/agent-chat/actionCatalog.ts';
import { parseAssistantMode } from '../supabase/functions/agent-chat/assistantMode.ts';
const role = Deno.args[0] ?? 'Finance';
const mode = parseAssistantMode(Deno.args[1]);
const gates = { composeEnabled: true, automationsEnabled: true, invoiceDraftsEnabled: true, remindersEnabled: true };
const tools = buildTools(true, null, mode);
const prompt = buildPlanAwarePrompt(50, role, { featureSwitches: null } as never, gates, true, mode);
const toolsChars = JSON.stringify(tools).length;
console.log(JSON.stringify({ role, mode, tools: tools.map((t) => t.function.name), toolsChars, promptChars: prompt.length,
  totalChars: toolsChars + prompt.length, approxTokens: Math.round((toolsChars + prompt.length) / 4) }));

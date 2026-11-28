/**
 * actionCatalog — the feature-gated action registry and tool catalog (THEME-CROSS-93):
 * BASE_ACTIONS/BASE_ACTION_BY_NAME, the Deno-env kill-switch flags, ASK_USER_TOOL,
 * buildTools/narrowQueryEntityTool (FR-MC-017, S4 switch narrowing) and the plan-aware
 * system prompt builder that composes the offer from the SAME catalog the loop registers.
 */
import {
  queryEntityAction,
  createActivityAction,
  updateTaskStatusAction,
  composeViewAction,
  notifyAction,
  createAutomationAction,
  askUserAction,
  AGENT_READ_ENTITIES,
} from './actions.ts';
import { makeWhatsOverdueAction } from './overdue.ts';
import { draftInvoiceAction } from './draftInvoice.ts';
import { remindOverdueAction } from './remindOverdue.ts';
import { queryStockAction } from './stockRead.ts';
import { buildAgentSystemPrompt } from './prompt.ts';
import { buildCatalogSystemPrompt, commonKeysFor } from './promptCatalog.ts';
import { findAction } from './catalog/findAction.ts';
import { readAction } from './readAction.ts';
import { actAction } from './actAction.ts';
import type { ToolMode } from './toolMode.ts';
import {
  isToolAllowed,
  offerableEntities,
  offerableTools,
  unavailableFeatureLabels,
  type FeatureSwitches,
} from './featureSwitches.ts';
import type { AgentAction, DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';
import type { ModelTool } from '../_shared/modelClient.ts';

import legacyParity from './catalog/legacy-parity.golden.json' with { type: 'json' };

/**
 * The record types the per-feature tools offered before the catalog existed (the S0 parity snapshot). The generated
 * catalog now carries many more tables; those are reached through `read`, so `legacy` and `both` keep offering
 * `query_entity` and the legacy prompt exactly what they offered before (FR-ACG-080, AC-ACG-038).
 */
const LEGACY_ENTITIES: ReadonlySet<string> = new Set(legacyParity.map((e) => e.key));
const legacyEntities = (): readonly string[] => AGENT_READ_ENTITIES.filter((key) => LEGACY_ENTITIES.has(key));

// ── Action registry (A3) ──────────────────────────────────────────────────────

/** Minimal ambient shape for Deno.env — avoids depending on the Deno global lib.d.ts, which
 * this file (imported by Node/Vitest, REC-1) does not have available at typecheck time. */
interface DenoEnvLike {
  env: { get(key: string): string | undefined };
}

/**
 * Base read+write actions (always registered). notify/create_automation (ADR-0044, FR-AAN-038)
 * are gated behind the AGENT_AUTOMATIONS Deno env flag — the server-side mirror of the SPA's
 * `agentAssistant` Vite flag (Deno cannot read a browser env var), the SAME pattern as
 * AGENT_PERSISTENCE in index.ts. With the flag off, the catalog omits both entries: no chat action
 * can create an automation and no notify producer runs. In a Deno-less context (Vitest/Node,
 * REC-1's test-import boundary), `Deno` is undefined and the flag defaults ON — matching
 * production's default-ON posture (mirrors AGENT_PERSISTENCE's `!== 'false'` default).
 */
const denoGlobal = (globalThis as { Deno?: DenoEnvLike }).Deno;
export const AUTOMATIONS_ENABLED = denoGlobal === undefined || denoGlobal.env.get('AGENT_AUTOMATIONS') !== 'false';
/** #787 kill switch: AGENT_INVOICE_DRAFTS=false removes draft_invoice without a redeploy (default ON; ON in
 *  a Deno-less test context, mirroring AUTOMATIONS_ENABLED). */
export const INVOICE_DRAFTS_ENABLED = denoGlobal === undefined || denoGlobal.env.get('AGENT_INVOICE_DRAFTS') !== 'false';
/** #1639 kill switch: AGENT_REMINDERS=false removes remind_overdue (and the overdue offer line) without a redeploy
 *  (default ON; ON in a Deno-less test context, mirroring INVOICE_DRAFTS_ENABLED). */
export const REMINDERS_ENABLED = denoGlobal === undefined || denoGlobal.env.get('AGENT_REMINDERS') !== 'false';
/**
 * The always-registered action catalogue, exported so the S4 completeness suite binds to the SHIPPED
 * registry instead of copying a tool list: a new gated tool added here fails that suite until it has a
 * switch-key row.
 */
export const BASE_ACTIONS: AgentAction[] = [
  queryEntityAction,
  queryStockAction,
  makeWhatsOverdueAction({ offerReminders: REMINDERS_ENABLED }),
  createActivityAction,
  updateTaskStatusAction,
  ...(INVOICE_DRAFTS_ENABLED ? [draftInvoiceAction] : []),
  ...(REMINDERS_ENABLED ? [remindOverdueAction] : []),
  ...(AUTOMATIONS_ENABLED ? [notifyAction, createAutomationAction] : []),
];
export const BASE_ACTION_BY_NAME = new Map<string, AgentAction>(BASE_ACTIONS.map((a) => [a.name, a]));

/** ask_user (ADR-0045 §2) — always registered, dispatched specially by runToolLoop. */
const ASK_USER_TOOL: ModelTool = {
  type: 'function',
  function: { name: askUserAction.name, description: askUserAction.description, parameters: askUserAction.inputSchema },
};

// ACTIONS and ACTION_BY_NAME are built per-call based on composeEnabled (Task 7/FR-CV-024).
// They are kept as module-level variables for the continuation/handleDecision helpers which
// don't receive composeEnabled directly; the handler passes the right map to helpers.

// ── Tool catalog builder (FR-MC-017) ──────────────────────────────────────────

/**
 * The tool catalog for ONE request (S4, FR-PLN-008). Two filters, both from the caller org's resolved
 * switches:
 *   1. a tool whose switch key is off is DROPPED (never renamed, never a dangling affordance —
 *      FR-AXP-010);
 *   2. `query_entity`'s `entity` enum is narrowed to the entities whose key is on, so the model is never
 *      told an off entity exists.
 * A `null` snapshot (resolver unavailable) offers everything — see featureResolution.ts.
 *
 * Exported so the prompt's tool index is built from the SAME catalog the loop offers (the prompt must
 * never advertise a tool that was not registered for this request).
 */
export function buildTools(
  composeEnabled: boolean | undefined,
  switches: FeatureSwitches | null | undefined,
  mode: ToolMode = 'legacy',
): ModelTool[] {
  if (mode === 'new') return buildCatalogTools(composeEnabled, switches);
  const tools: ModelTool[] = offerableTools(BASE_ACTIONS.map((a) => toModelTool(a)), switches);
  tools.push(ASK_USER_TOOL);
  if (composeEnabled && isToolAllowed(composeViewAction.name, switches)) tools.push(toModelTool(composeViewAction));
  const legacy = tools.map((tool) => tool.function.name === 'query_entity' ? narrowQueryEntityTool(tool, switches) : tool);
  // `both` = today's tools plus the catalog tools (FR-ACG-080); the prompt tells the model to prefer the new ones.
  return mode === 'both' ? [...legacy, ...catalogActions().filter((a) => isToolAllowed(a.name, switches)).map(toModelTool)] : legacy;
}

const toModelTool = (a: AgentAction): ModelTool => ({
  type: 'function',
  function: { name: a.name, description: a.description, parameters: a.inputSchema },
});

/** The catalog tools. A function, not a constant: `actAction` imports this module (a cycle), so it is read lazily. */
const catalogActions = (): AgentAction[] => [findAction, readAction, actAction];

/**
 * Resolve a tool name to its action for one request. The base (legacy) registry always resolves, so an
 * approval raised before a mode change can still complete; catalog tools resolve only when the mode offers them.
 */
export function actionForMode(name: string, mode: ToolMode): AgentAction | undefined {
  return BASE_ACTION_BY_NAME.get(name) ?? catalogActionFor(name, mode);
}

/** Look up a catalog tool by name, or `undefined` when the mode does not offer it (`legacy` offers none). */
export function catalogActionFor(name: string, mode: ToolMode): AgentAction | undefined {
  return mode === 'legacy' ? undefined : catalogActions().find((a) => a.name === name);
}

/**
 * The `new` set (FR-ACG-001, AC-ACG-036): `find`, `read`, `act`, `ask_user`, `compose_view`, plus `notify`
 * while automations are on. Same plan-switch filters as the legacy set: an off tool is dropped, never renamed.
 */
function buildCatalogTools(composeEnabled: boolean | undefined, switches: FeatureSwitches | null | undefined): ModelTool[] {
  const tools = catalogActions().filter((a) => isToolAllowed(a.name, switches)).map(toModelTool);
  tools.push(ASK_USER_TOOL);
  if (composeEnabled && isToolAllowed(composeViewAction.name, switches)) tools.push(toModelTool(composeViewAction));
  if (AUTOMATIONS_ENABLED && isToolAllowed(notifyAction.name, switches)) tools.push(toModelTool(notifyAction));
  return tools;
}

/**
 * Copy the shipped `query_entity` tool with its entity enum narrowed to the offered entities. Only the
 * enum is replaced — every other schema key (columns/filter/order_by/group_by/sum/limit/as) is the
 * SHIPPED schema object, so the action-side validation stays the authority.
 */
function narrowQueryEntityTool(tool: ModelTool, switches: FeatureSwitches | null | undefined): ModelTool {
  const schema = tool.function.parameters as { properties?: { entity?: Record<string, unknown> } };
  const entity = schema?.properties?.entity;
  if (!schema?.properties || !entity) return tool;
  return {
    ...tool,
    function: {
      ...tool.function,
      parameters: {
        ...schema,
        properties: {
          ...schema.properties,
          entity: { ...entity, enum: offerableEntities(switches, legacyEntities()) },
        },
      },
    },
  };
}

export function buildPlanAwarePrompt(
  rowCap: number,
  role: string | null,
  deputyCtx: DeputyContext,
  gates: {
    composeEnabled: boolean | undefined;
    automationsEnabled: boolean;
    invoiceDraftsEnabled: boolean;
    remindersEnabled: boolean;
  },
  allowCompose: boolean,
  mode: ToolMode = 'legacy',
): string {
  const switches = deputyCtx.featureSwitches ?? null;
  const offered = buildTools(allowCompose ? gates.composeEnabled : false, switches, mode);
  if (mode === 'new') {
    return buildCatalogSystemPrompt({
      role,
      lang: deputyCtx.language === 'id' ? 'id' : 'en',
      offered: new Set(offered.map((t) => t.function.name)),
      unavailableFeatures: unavailableFeatureLabels(switches),
      rowCap,
      commonKeys: commonKeysFor({ role, switches }),
    });
  }
  const entities = offerableEntities(switches, legacyEntities());
  const legacy = buildAgentSystemPrompt(entities, rowCap, role, {
    composeEnabled: gates.composeEnabled,
    automationsEnabled: gates.automationsEnabled,
    invoiceDraftsEnabled: gates.invoiceDraftsEnabled,
    remindersEnabled: gates.remindersEnabled,
    offeredTools: new Set(offered.map((t) => t.function.name)),
    offeredEntities: new Set<string>(entities),
    unavailableFeatures: unavailableFeatureLabels(switches),
  });
  return mode === 'both' ? legacy + PREFER_CATALOG_TOOLS : legacy;
}

/** `both` mode (FR-ACG-080): the model sees old and new tools and is told which to use. */
const PREFER_CATALOG_TOOLS =
  '\n\n## Prefer the catalog tools\n\nTools `find`, `read` and `act` are also registered. Prefer them over the older tools: ' +
  '`find` first to learn a record type or an action, `read` to read records, `act` to prepare a change. ' +
  'Use an older tool only when the catalog tools cannot do the job.\n';

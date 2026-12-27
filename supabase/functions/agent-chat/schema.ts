/**
 * QUERY_ENTITY_SCHEMA — JSON Schema for the query_entity tool input_schema.
 * COMPOSE_VIEW_INPUT_SCHEMA — JSON Schema for the compose_view tool input_schema (A4).
 *
 * D3/R1: plain JSON Schema object, NOT Zod. Mirrors compose-view/schema.ts style.
 * Enum is built from AGENT_READ_ENTITIES (projects, companies — D5).
 * Importable in both Deno (edge function) and Node/Vitest (co-located tests).
 *
 * FR-AR-009: the schema constrains the model's tool inputs; the action validates them.
 * FR-CV-001 / Task 5 NOTE: the compose_view TOOL input schema is { prompt: string }
 * (what the model fills in when it calls the tool). COMPOSITION_SPEC_SCHEMA — defined in
 * compose-view/schema.ts — is the schema the model uses INSIDE composeSpec when tool-forcing
 * the inner compose call; import it from its defining module.
 * Both reuse the same compileCompositionSpec compiler — the boundary is unchanged (D-A4-1).
 */

import { AGENT_READ_ENTITIES, AGENT_READ_ROW_CAP, AGENT_AGGREGATE_ROW_CAP } from './readEntities.ts';

// ── Write action schemas (A3) ─────────────────────────────────────────────────

export const CREATE_ACTIVITY_SCHEMA = {
  type: 'object' as const,
  required: ['contactId', 'kind', 'subject'] as string[],
  additionalProperties: false,
  properties: {
    contactId: { type: 'string' as const, description: "Parent contact id (the caller's own org)." },
    kind: {
      type: 'string' as const,
      enum: ['call', 'email', 'meeting', 'note'] as string[],
      description: 'Activity kind.',
    },
    subject: { type: 'string' as const, maxLength: 200, description: 'Short subject line.' },
    body: { type: 'string' as const, maxLength: 2000, description: 'Optional detail.' },
    occurredAt: { type: 'string' as const, description: 'ISO-8601; defaults to now if omitted.' },
  },
};

export const UPDATE_TASK_STATUS_SCHEMA = {
  type: 'object' as const,
  required: ['taskId', 'status'] as string[],
  additionalProperties: false,
  properties: {
    taskId: { type: 'string' as const, description: "Task id (the caller's own org)." },
    status: {
      type: 'string' as const,
      enum: ['To Do', 'In Progress', 'Done', 'Blocked'] as string[],
      description: 'New task status.',
    },
  },
};

// ── notify / create_automation schemas (ADR-0044 §1/§5, FR-AAN-026/029) ──────────

export const NOTIFY_SCHEMA = {
  type: 'object' as const,
  required: ['title'] as string[],
  additionalProperties: false,
  properties: {
    title: { type: 'string' as const, maxLength: 200, description: 'Short notification title.' },
    body: { type: 'string' as const, maxLength: 2000, description: 'Optional detail.' },
    severity: {
      type: 'string' as const,
      enum: ['info', 'warning', 'critical'] as string[],
      description: 'Notification severity; defaults to info.',
    },
    metadata: {
      type: 'object' as const,
      description:
        'Optional deep-link context: { source?, automation_id?, run_id?, entity?: {type,id,label} }.',
    },
  },
};

export const CREATE_AUTOMATION_SCHEMA = {
  type: 'object' as const,
  required: ['kind', 'prompt'] as string[],
  additionalProperties: false,
  properties: {
    kind: {
      type: 'string' as const,
      enum: ['schedule', 'trigger'] as string[],
      description: 'schedule = cron-driven; trigger = event-driven (procurement status events).',
    },
    prompt: { type: 'string' as const, maxLength: 2000, description: 'The goal handed to the agent loop when it fires.' },
    schedule: { type: 'string' as const, description: "Cron expression in the time zone of the organisation (08:00 means 08:00 on the organisation's clock, not UTC); required when kind='schedule'." },
    trigger_on: {
      type: 'object' as const,
      required: ['source', 'event'] as string[],
      additionalProperties: false,
      properties: {
        source: { type: 'string' as const },
        event: { type: 'string' as const },
      },
      description: "{ source, event }; required when kind='trigger'.",
    },
    condition: { type: 'string' as const, maxLength: 500, description: 'Optional NL condition, evaluated by a small model.' },
    timeout_s: { type: 'integer' as const, minimum: 1, maximum: 3600, description: 'Hard wall-clock cap per fired run; defaults to 120.' },
  },
};

export const QUERY_ENTITY_SCHEMA = {
  type: 'object' as const,
  required: ['entity'] as string[],
  additionalProperties: false,
  properties: {
    entity: {
      type: 'string' as const,
      enum: AGENT_READ_ENTITIES as unknown as string[],
      description:
        "Whitelisted entity to read (the caller's own rows only — RLS-scoped).",
    },
    columns: {
      type: 'array' as const,
      items: { type: 'string' as const },
      description:
        "Subset of the entity's allowed columns; omit for all allowed columns.",
    },
    filter: {
      type: 'array' as const, minItems: 1, maxItems: 3,
      items: {
        type: 'object' as const, required: ['column', 'op', 'value'] as string[], additionalProperties: false,
        properties: {
          column: { type: 'string' as const },
          op: { type: 'string' as const, enum: ['eq', 'in', 'neq', 'lt', 'lte', 'gt', 'gte'] },
          value: { description: 'Scalar for comparisons; array of strings for in.' },
        },
      },
    },
    order_by: {
      type: 'object' as const, required: ['column', 'direction'] as string[], additionalProperties: false,
      properties: { column: { type: 'string' as const }, direction: { type: 'string' as const, enum: ['asc', 'desc'] } },
    },
    group_by: { type: 'string' as const, description: `Group caller-visible rows and count each group, up to the ${AGENT_AGGREGATE_ROW_CAP}-row cap and 200 returned groups.` },
    sum: { type: 'string' as const, description: 'Sum a whitelisted numeric column; requires group_by.' },
    limit: {
      type: 'integer' as const,
      minimum: 1,
      maximum: AGENT_READ_ROW_CAP,
      description: `Maximum rows to return. Hard cap is ${AGENT_READ_ROW_CAP}.`,
    },
    as: {
      type: 'string' as const,
      enum: ['table'] as string[],
      description:
        'Optional presentation hint (ADR-0045 DEC-2): when "table", the handler renders the result as an inline data table widget instead of describing it in text. Omit for the default text summary.',
    },
  },
};

/**
 * ASK_USER_SCHEMA — JSON Schema for the ask_user tool input (ADR-0045 §2, FR-ATC-008).
 * The model calls this to pose a structured clarifying question inline; the handler
 * emits it as a status{kind:'question'} event and ends the stream (same interaction
 * family as the A3 needs-approval propose branch — resolved via control('answer')).
 */
export const ASK_USER_SCHEMA = {
  type: 'object' as const,
  required: ['prompt', 'options'] as string[],
  additionalProperties: false,
  properties: {
    prompt: {
      type: 'string' as const,
      maxLength: 300,
      description: 'The clarifying question to show the user.',
    },
    options: {
      type: 'array' as const,
      items: {
        type: 'object' as const,
        required: ['id', 'label'] as string[],
        additionalProperties: false,
        properties: {
          id: { type: 'string' as const },
          label: { type: 'string' as const },
        },
      },
      description: 'The choices to present as tappable chips.',
    },
    allowFreeText: {
      type: 'boolean' as const,
      description: 'Whether to also offer a free-text answer box.',
    },
  },
};

/**
 * COMPOSE_VIEW_INPUT_SCHEMA — the tool input schema the model sees when it decides to call
 * the compose_view tool. The model fills in { prompt } with the user's request for a view.
 *
 * NOTE: This is NOT COMPOSITION_SPEC_SCHEMA. COMPOSITION_SPEC_SCHEMA is the inner schema
 * used by composeSpec when tool-forcing the model to produce a CompositionSpec.
 * These are two different schemas at two different layers (FR-CV-001 / Task 5 NOTE / D-A4-1).
 */
export const COMPOSE_VIEW_INPUT_SCHEMA = {
  type: 'object' as const,
  required: ['prompt'] as string[],
  additionalProperties: false,
  properties: {
    prompt: {
      type: 'string' as const,
      description: "The user's natural-language request describing the dashboard view to compose.",
      maxLength: 2000,
    },
  },
};

/** whats_overdue (#787, ADR-0079 §1) — deliberately NO arguments: one call, nothing for a weak model to get wrong. */
export const WHATS_OVERDUE_SCHEMA = {
  type: 'object' as const,
  required: [] as string[],
  additionalProperties: false,
  properties: {},
};

/**
 * QUERY_STOCK_SCHEMA (#1721) — JSON Schema for the query_stock tool input.
 * One read tool for the two stock surfaces the generic query_entity path cannot serve (0413 leaves
 * stock_balances/stock_ledger without a client SELECT grant): on-hand balances and the movement
 * ledger. `item`/`warehouse` accept a name fragment (resolved server-side under the caller's RLS)
 * or a raw id — the demo question names both.
 */
export const QUERY_STOCK_SCHEMA = {
  type: 'object' as const,
  required: ['topic'] as string[],
  additionalProperties: false,
  properties: {
    topic: {
      type: 'string' as const,
      enum: ['on_hand', 'movements'] as string[],
      description:
        '"on_hand" = current stock on hand per item × warehouse (the "what is in stock?" question). "movements" = the stock ledger: what moved in/out, when, and the running quantity after.',
    },
    item: {
      type: 'string' as const,
      maxLength: 200,
      description: 'Stock item: its name (a fragment like "solar panel" works) or its id. Omit for all items.',
    },
    warehouse: {
      type: 'string' as const,
      maxLength: 200,
      description: 'Warehouse/store: its name (a fragment like "central" works) or its id. Omit for all warehouses.',
    },
    includeZero: {
      type: 'boolean' as const,
      description: 'topic "on_hand" only: include rows with zero on hand (default false).',
    },
    projectId: {
      type: 'string' as const,
      description: 'topic "movements" only: a project id to scope the movements to.',
    },
    documentId: {
      type: 'string' as const,
      description: 'topic "movements" only: a stock document id to scope the movements to.',
    },
    from: {
      type: 'string' as const,
      description: 'topic "movements" only: YYYY-MM-DD lower bound on the movement date.',
    },
    to: {
      type: 'string' as const,
      description: 'topic "movements" only: YYYY-MM-DD upper bound on the movement date.',
    },
    limit: {
      type: 'integer' as const,
      minimum: 1,
      maximum: 200,
      description: 'topic "movements" only: maximum movements to return (1–200, default 100).',
    },
  },
};

/** remind_overdue (#1639) — the model's REQUEST; the server resolves recipients from the caller's overdue tasks. */
export const REMIND_OVERDUE_SCHEMA = {
  type: 'object' as const,
  required: [] as string[],
  additionalProperties: false,
  properties: {
    task: { type: 'string', maxLength: 200, description: 'Optional: the overdue task the user named. Omit to remind everyone whose overdue task is shown.' },
  },
};

/** draft_invoice (#787, ADR-0079) — the model's REQUEST; the server resolves it before the chip. */
export const DRAFT_INVOICE_SCHEMA = {
  type: 'object' as const,
  required: [] as string[],
  additionalProperties: false,
  properties: {
    workOrder: { type: 'string' as const, maxLength: 100, description: 'Work order number (e.g. WO-20261001-001) or its title. Give this OR milestone.' },
    milestone: { type: 'string' as const, maxLength: 100, description: 'Milestone name, or its number within the project (e.g. "2"). Give this OR workOrder.' },
    project: { type: 'string' as const, maxLength: 200, description: 'Project id, number, code or name. Use the context-hint id when the user is on a project page.' },
    amount: { type: 'number' as const, exclusiveMinimum: 0, description: 'Amount to invoice BEFORE tax — only if the user stated it. Needed for a milestone.' },
    itemCode: { type: 'string' as const, maxLength: 140, description: 'ERPNext item code (organisations connected to ERPNext only) — only if the user named or picked one.' },
  },
};

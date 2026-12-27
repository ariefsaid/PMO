/**
 * agent-runtime port — the PMO-owned seam.
 *
 * This file contains ONLY type/interface exports (no runtime values).
 * No concrete adapter (PmoNativeRuntime, AgentNativeRuntime) may be imported here.
 * All callers depend on this port; the adapter is resolved by the factory/provider (A2).
 *
 * ADR-0040 Option A — the B-shaped seam.
 * NFR-AR-SEC-007: port is pure types; no adapter leakage.
 * D3/R1: inputSchema is a JSON Schema object (NOT ZodType).
 */

export type AgentRunStatus =
  | 'queued'
  | 'running'
  | 'paused'
  | 'needs-approval'
  | 'completed'
  | 'errored';

export interface AgentRun {
  id: string;
  title: string;
  status: AgentRunStatus;
  progress?: number;
}

export type AgentEventType =
  | 'user'
  | 'assistant'
  | 'tool'
  | 'artifact'
  | 'status'
  | 'system';

/**
 * One source of a final answer (FR-ACG-085): a record type read or a guide page found in the turn. Titles are
 * the type's own description or the page's title — never a record's title or any row value.
 */
export interface AnswerSource {
  kind: 'record' | 'guide';
  /** Record-type key, or the guide page path. */
  key: string;
  title: string;
  /** In-app path of a guide page. */
  path?: string;
}

export interface AgentEvent {
  id: string;
  runId: string;
  type: AgentEventType;
  text?: string;
  /** tool input/result, terminal { status: AgentRunStatus } — narrowed by type */
  payload?: unknown;
  /** FR-ACG-085: on a final `assistant` answer, the record types read and guide pages found this turn. No row data. */
  sources?: AnswerSource[];
  /** ISO-8601 */
  createdAt: string;
}

export interface RunContext {
  route?: string;
  /**
   * FR-ACG-054: the app language the user reads (`'id'` for Bahasa Indonesia). The server validates
   * it and treats a missing or unknown value as English; `find` ranks this language first.
   */
  language?: 'en' | 'id';
  /** @deprecated use entity.id — retained dormant (no caller populates it, DEC-4). */
  entityId?: string;
  /** ADR-0045 §2/§3 — the entity currently in view; a grounding hint, never an authorization signal. */
  entity?: { type: string; id: string; label: string };
  /** Reserved — not populated in v1 (ADR-0045, plan §5 "selection deferred"). */
  selection?: unknown;
}

/**
 * Minimal Supabase-like interface for query_entity action.
 * ALWAYS the verified caller JWT-scoped client (deputy auth). NEVER service_role.
 * NFR-AR-SEC-002: no service-role member by construction.
 *
 * Shaped to support:
 *   .select().limit()
 *   .select().eq().limit()
 *   .select().in().limit()
 *   .select().is().eq().limit()  (the internal hard filter, C5d/AC-CUA-002 — applied BEFORE any
 *   .select().is().in().limit()   user-supplied filter; `is()` returns the same chainable shape.)
 */
export interface ReadQueryBuilder extends PromiseLike<{ data: unknown[] | null; error: unknown }> {
  eq(column: string, value: string | number): ReadQueryBuilder;
  in(column: string, values: string[]): ReadQueryBuilder;
  neq(column: string, value: string | number): ReadQueryBuilder;
  lt(column: string, value: string | number): ReadQueryBuilder;
  lte(column: string, value: string | number): ReadQueryBuilder;
  gt(column: string, value: string | number): ReadQueryBuilder;
  gte(column: string, value: string | number): ReadQueryBuilder;
  is(column: string, value: null): ReadQueryBuilder;
  order(column: string, options: { ascending: boolean }): ReadQueryBuilder;
  limit(n: number): PromiseLike<{ data: unknown[] | null; error: unknown }>;
  range(from: number, to: number): PromiseLike<{ data: unknown[] | null; error: unknown }>;
}

export interface SupabaseLike {
  from(table: string): {
    select(columns: string): ReadQueryBuilder;
  };
}

/** Deputy context — always carries the caller-JWT supabase client. NEVER service_role. */
export interface DeputyContext {
  approvalId?: string;
  jwt: string;
  userId: string;
  orgId: string;
  supabase: SupabaseLike;
  /** #787 / ADR-0079: the caller's role as read under their own JWT at turn start (profiles.role). A scoping and
   *  UX input for coarse tools — never an authority (RLS and the served write path are). */
  role?: string | null;
  /**
   * Plans S4 / FR-PLN-008: the caller org's resolved plan switches (`key → enabled`), read ONCE per
   * request under the caller's own JWT (`resolved_org_features()`), so an action can refuse a
   * module whose key is off even when the handler's offering filter was bypassed. Optional and
   * nullable by contract: `null`/absent means "not resolved" — nothing is known to be off — because
   * the entitlement read is an offering filter, never the enforcement authority (RLS / the served
   * write path remain it). Only an explicit `false` is off.
   */
  featureSwitches?: Readonly<Record<string, boolean>> | null;
  /**
   * FR-ACG-054 / AC-ACG-033: the user's app language, validated by the handler (`'en'` or `'id'`;
   * anything else becomes `'en'`). `find` ranks this language first and the prompt tells the model
   * to answer in it. Absent means English, so an older client keeps working.
   */
  language?: 'en' | 'id';
}

/** ADR-0079 §2: what an async `prepare` returns. `value` becomes the chip's structuredArgs; `summary` its text. */
export type PrepareResult =
  | { ok: true; value: object; summary: string }
  | { ok: false; error: Record<string, unknown> };

export interface AgentAction {
  name: string;
  description: string;
  /** JSON Schema → model tool parameters (D3/R1 — not ZodType) */
  inputSchema: object;
  /** A1 ships ['agent'] */
  surfaces?: ('ui' | 'agent' | 'mcp' | 'cli')[];
  /** A1 read-only actions ⇒ false */
  confirm?: boolean;
  /**
   * ADR-0051: optional materiality predicate. Returns true when this specific
   * validated input should surface the human approval chip; false auto-approves
   * through the handler's forced dispatch path. UX-only: RLS/RPCs remain the
   * enforcement authority.
   */
  needsApproval?: (input: unknown, ctx: DeputyContext) => boolean;
  /**
   * ADR-0079 §2: optional async resolution of a confirm action's proposal, run under the deputy context AFTER
   * `validate` and BEFORE the chip. Prepared catalog actions can auto-approve only when explicitly configured.
   */
  prepare?: (input: unknown, ctx: DeputyContext) => Promise<PrepareResult>;
  /** ADR-0079 §2: validates the REPLAYED prepared value on approve (an allow-list rebuild of `prepare`'s value). */
  validatePrepared?: (input: unknown) => { ok: true; value: unknown } | { ok: false; error: string };
  run: (input: unknown, ctx: DeputyContext) => Promise<unknown>;
}

export interface AgentTurnAttachments {
  /** Tier-2 attachments: caller-scoped references, never raw bytes. */
  attachmentIds?: string[];
  /** Existing persisted thread to bind a fresh run to, used by pre-uploaded attachments. */
  threadId?: string;
}

export interface AgentRuntime {
  createRun(input: { goal: string; context?: RunContext } & AgentTurnAttachments): Promise<AgentRun>;
  followUp(runId: string, message: string, input?: AgentTurnAttachments): Promise<void>;
  control(
    runId: string,
    cmd: 'pause' | 'resume' | 'cancel' | 'approve' | 'reject' | 'answer',
    payload?: AgentAnswer,
  ): Promise<void>;
  subscribe(runId: string): AsyncIterable<AgentEvent>;
  /**
   * Release a run's client-side state. Called when the user starts a new conversation
   * (the only path that mints a new run) or permanently ends a run (stop/cancel), so a
   * completed conversation's accumulated transcript is freed and the adapter's per-run
   * state stays bounded. NOT called on a plain 'completed' — a follow-up may still
   * continue the run, so its state must survive completion (multi-turn contract, D8/R5).
   * Optional so test fakes / alternative adapters need not implement it.
   */
  dispose?(runId: string): void;

  /**
   * Adopt a run loaded from history into client state so a FOLLOW-UP can continue it.
   * openThread restores the transcript for display + points runId at the historical run,
   * but the adapter has no per-run state for it — without adoption the next message
   * hangs (no state → followUp/subscribe early-return). Seeds the accumulated transcript
   * (user/assistant turns) so the next turn replays full context (D8/R5). Optional so
   * test fakes / alternative adapters need not implement it.
   */
  adoptRun?(
    runId: string,
    messages: Array<{ role: 'user' | 'assistant'; content: string }>,
    opts?: { threadId?: string },
  ): void;
}

/**
 * Payload shape for AgentEvent{type:'status'} — the general run-lifecycle status
 * frame (queued/running/paused/completed/errored). `status` is narrowed to the
 * SAME closed union as `AgentRun.status` (`AgentRunStatus`) so a typo or a new,
 * un-plumbed status value is a compile error at every call site that switches on
 * it, not just a silent `string` mismatch. `error` stays a loose `string` by
 * design (docs/specs/agent-posthog-events.spec.md: "the existing enum-like
 * `payload.error` value" — the server can add new error codes without a client
 * type change; `error_code` on `agent_run_errored` is intentionally `string`).
 */
export interface RunStatusPayload {
  status: AgentRunStatus;
  error?: string;
}

// ── A3: needs-approval / write_resolved event payload types ──────────────────

/** Payload shape for AgentEvent{type:'status', payload:NeedsApprovalPayload} (FR-AW-012). */
export interface NeedsApprovalPayload {
  status: 'needs-approval';
  pendingId: string;
  actionName: string;
  /** Server-composed human-readable summary — NOT model-generated (D-A3-5). */
  humanSummary: string;
  /** Validated tool input — or, for an action with `prepare`, the server-resolved record (ADR-0079). */
  structuredArgs: object;
}

/** Payload shape for AgentEvent{type:'system', payload:WriteResolvedPayload} (FR-AW-013). */
export interface WriteResolvedPayload {
  event: 'write_resolved';
  decision: 'approved' | 'rejected';
  actionName: string;
  /** Echo of the pendingId from the chip for UI correlation. */
  pendingId: string;
  /** False when the person approved but the change was refused, so nothing was saved. Absent on a change that was made. */
  done?: boolean;
  /** With `done: false`: no answer came back, or only a part is saved, so the person must check the record. */
  unsure?: boolean;
}

// ── ADR-0045: ask-user question / answer payload types ───────────────────────

/** Payload shape for AgentEvent{type:'status', payload:QuestionPayload} (FR-ATC-008). */
export interface QuestionPayload {
  kind: 'question';
  questionId: string;
  prompt: string;
  options: { id: string; label: string }[];
  allowFreeText?: boolean;
  stepNumber?: number;
  stepCount?: number;
}

/** The answer wire shape carried on a re-POST resolving a pending question (DEC-1). */
export interface AgentAnswer {
  questionId: string;
  optionId?: string;
  freeText?: string;
}

/** Extended SupabaseLike that also supports write operations (A3 write actions). */
export interface SupabaseLikeWithWrites extends SupabaseLike {
  from(table: string): {
    select(columns: string): ReadQueryBuilder;
    insert(row: object): {
      select(): { single(): PromiseLike<{ data: unknown; error: unknown }> };
    };
    update(patch: object): {
      // The real supabase-js builder stays chainable after .eq() — an update may .select() the
      // affected rows back. Write actions that must PROVE a row changed (#1315) use it: RLS
      // filters a refused UPDATE to 0 rows with no error, so only the returned rows distinguish
      // "updated" from "silently refused". Kept PromiseLike-intersected so existing callers
      // awaiting .eq() directly are unaffected.
      eq(column: string, value: string): {
        select(columns?: string): PromiseLike<{ data: unknown; error: unknown }>;
      } & PromiseLike<{ data: unknown; error: unknown }>;
    };
  };
}

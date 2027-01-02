import { supabase } from '@/src/lib/supabase/client';
import { AppError, toAppError } from '@/src/lib/appError';

/**
 * Labour in project cost: the setting, the effect of a change, the records to check, and the save. Data access only.
 * Admin and Finance change it, an Executive reads the state; the database functions are the authority (ADR-0016).
 * Amounts and hours are exact text. An answer with a missing figure is refused, never read as a smaller amount.
 */
const STATES = ['counted', 'off', 'ledger', 'money_off'] as const;
export interface LabourCountState { state: (typeof STATES)[number]; from: string | null; changedAt: string | null; changedBy: string | null }

export interface LabourCountChange { mode: 'on' | 'move' | 'off'; from: string; /** Cost in money is turned off in the same save. */ moneyOff: boolean }

export interface LabourCountProject {
  id: string; name: string; closed: boolean; archived: boolean; currency: string; costNow: string | null;
  /** The change in cost, with its sign. Null is unknown. */
  labour: string | null; costAfter: string | null; leftAfter: string | null; unpricedHours: string;
}
export interface LabourCountEffect { currency: string; fingerprint: string; projects: LabourCountProject[] }

export interface LabourCountRecord {
  kind: 'purchase' | 'claim'; id: string; projectName: string; title: string; party: string | null; paidOn: string | null; amount: string;
  /** The claim names a purchase that counts, so it adds nothing here. */
  countedWithPurchase: boolean;
}
/** `rows` holds at most 200 records; `count` and `total` cover all of them. */
export interface LabourCountDoubleCheck { count: number; total: string; rows: LabourCountRecord[] }

type Fields = Record<string, unknown>;
const DECIMAL = /^-?\d+(\.\d+)?$/;
const refuse = (): never => { throw new AppError('Labour in project cost reading unavailable', 'invalid-labour-count'); };
const fields = (v: unknown): Fields => (typeof v === 'object' && v !== null && !Array.isArray(v) ? { ...v } : refuse());
const list = (v: unknown): Fields[] => (Array.isArray(v) ? v.map(fields) : refuse());
const text = (v: unknown): string => (typeof v === 'string' ? v : refuse());
const decimal = (v: unknown): string => (DECIMAL.test(text(v)) ? text(v) : refuse());
const orNull = (read: (v: unknown) => string, v: unknown): string | null => (v === null ? null : read(v));

export async function getLabourCountState(): Promise<LabourCountState> {
  const { data, error } = await supabase.rpc('labour_count_state');
  if (error) throw toAppError(error);
  const d = fields(data);
  return { state: STATES.find((s) => s === d.state) ?? refuse(), from: orNull(text, d.from), changedAt: orNull(text, d.changed_at), changedBy: orNull(text, d.changed_by) };
}

export async function getLabourCountEffect(change: LabourCountChange): Promise<LabourCountEffect> {
  const { data, error } = await supabase.rpc('labour_count_effect', { p_mode: change.mode, p_from: change.from, p_money_off: change.moneyOff });
  if (error) throw toAppError(error);
  const d = fields(data);
  return {
    currency: text(d.currency), fingerprint: text(d.fingerprint),
    projects: list(d.projects).map((p) => ({
      id: text(p.id), name: text(p.name), closed: p.closed === true, archived: p.archived === true, currency: text(p.currency),
      costNow: orNull(decimal, p.cost_now), labour: orNull(decimal, p.labour), costAfter: orNull(decimal, p.cost_after),
      leftAfter: orNull(decimal, p.left_after), unpricedHours: decimal(p.unpriced_hours),
    })),
  };
}

export async function getLabourCountDoubleCheck(from: string): Promise<LabourCountDoubleCheck> {
  const { data, error } = await supabase.rpc('labour_count_double_check', { p_from: from });
  if (error) throw toAppError(error);
  const d = fields(data);
  return {
    count: typeof d.count === 'number' ? d.count : refuse(), total: decimal(d.total),
    rows: list(d.rows).map((r) => ({
      kind: r.kind === 'purchase' || r.kind === 'claim' ? r.kind : refuse(), id: text(r.id), projectName: text(r.project_name), title: text(r.title),
      party: orNull(text, r.party), paidOn: orNull(text, r.paid_on), amount: decimal(r.amount), countedWithPurchase: r.counted_with_purchase === true,
    })),
  };
}

/** `fingerprint` names the figures the person saw. The database saves nothing when they changed since. */
export async function applyLabourCount(change: LabourCountChange & { fingerprint: string }): Promise<void> {
  const { error } = await supabase.rpc('labour_count_apply', {
    p_mode: change.mode, p_from: change.from, p_fingerprint: change.fingerprint, p_money_off: change.moneyOff,
  });
  if (error) throw toAppError(error);
}

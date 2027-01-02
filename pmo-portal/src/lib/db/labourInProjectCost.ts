import { supabase } from '@/src/lib/supabase/client';
import { toAppError } from '@/src/lib/appError';
import { wireValidator } from '@/src/lib/wireDoc';

/**
 * Labour in project cost: the setting, the effect of a change, the records to check, and the save. Data access only.
 * Admin and Finance change it, an Executive reads the state; the database functions are the authority (ADR-0016).
 * Amounts and hours are exact text. An answer with a missing figure is refused, never read as a smaller amount.
 */
const STATES = ['counted', 'off', 'ledger', 'money_off'] as const;
const RECORD_KINDS = ['purchase', 'claim'] as const;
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

const v = wireValidator('Labour in project cost reading unavailable', 'invalid-labour-count');

export async function getLabourCountState(): Promise<LabourCountState> {
  const { data, error } = await supabase.rpc('labour_count_state');
  if (error) throw toAppError(error);
  const d = v.rec(data, 'response');
  return {
    state: v.oneOf(d.state, STATES, 'state'),
    from: d.from === null ? null : v.text(d.from, 'from'),
    changedAt: d.changed_at === null ? null : v.text(d.changed_at, 'changed_at'),
    changedBy: d.changed_by === null ? null : v.text(d.changed_by, 'changed_by'),
  };
}

export async function getLabourCountEffect(change: LabourCountChange): Promise<LabourCountEffect> {
  const { data, error } = await supabase.rpc('labour_count_effect', { p_mode: change.mode, p_from: change.from, p_money_off: change.moneyOff });
  if (error) throw toAppError(error);
  const d = v.rec(data, 'response');
  return {
    currency: v.text(d.currency, 'currency'), fingerprint: v.text(d.fingerprint, 'fingerprint'),
    projects: v.arr(d.projects, 'projects').map((item, i) => {
      const p = v.rec(item, `projects[${i}]`);
      return {
        id: v.text(p.id, 'id'), name: v.text(p.name, 'name'), closed: p.closed === true, archived: p.archived === true, currency: v.text(p.currency, 'currency'),
        costNow: p.cost_now === null ? null : v.decimal(p.cost_now, 'cost_now'),
        labour: p.labour === null ? null : v.decimal(p.labour, 'labour'),
        costAfter: p.cost_after === null ? null : v.decimal(p.cost_after, 'cost_after'),
        leftAfter: p.left_after === null ? null : v.decimal(p.left_after, 'left_after'),
        unpricedHours: v.decimal(p.unpriced_hours, 'unpriced_hours'),
      };
    }),
  };
}

export async function getLabourCountDoubleCheck(from: string): Promise<LabourCountDoubleCheck> {
  const { data, error } = await supabase.rpc('labour_count_double_check', { p_from: from });
  if (error) throw toAppError(error);
  const d = v.rec(data, 'response');
  return {
    count: typeof d.count === 'number' ? d.count : v.fail('count'), total: v.decimal(d.total, 'total'),
    rows: v.arr(d.rows, 'rows').map((item, i) => {
      const r = v.rec(item, `rows[${i}]`);
      return {
        kind: v.oneOf(r.kind, RECORD_KINDS, 'kind'), id: v.text(r.id, 'id'), projectName: v.text(r.project_name, 'project_name'), title: v.text(r.title, 'title'),
        party: r.party === null ? null : v.text(r.party, 'party'),
        paidOn: r.paid_on === null ? null : v.text(r.paid_on, 'paid_on'),
        amount: v.decimal(r.amount, 'amount'), countedWithPurchase: r.counted_with_purchase === true,
      };
    }),
  };
}

/** `fingerprint` names the figures the person saw. The database saves nothing when they changed since. */
export async function applyLabourCount(change: LabourCountChange & { fingerprint: string }): Promise<void> {
  const { error } = await supabase.rpc('labour_count_apply', {
    p_mode: change.mode, p_from: change.from, p_fingerprint: change.fingerprint, p_money_off: change.moneyOff,
  });
  if (error) throw toAppError(error);
}

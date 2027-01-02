import { describe, expect, it } from 'vitest';
import { settingsGroupForHash } from '@/src/lib/admin/settingsGroups';
import { currentSteps, decidedTax, heldStep, requestMoney, STEP_SETTINGS_PATH, stepsOfRequest, stepsAfterResend } from './stepModel';
import { detailOf, step } from './testDetail';

describe('the steps of a request', () => {
  it('shows project, documents, tax, finance and payment, and a step without a row has not started', () => {
    const detail = detailOf({ steps: [step('project', 'done'), step('documents', 'waiting'), step('tax', 'waiting')] });
    expect(stepsOfRequest(detail).map((s) => [s.key, s.state])).toEqual([
      ['project', 'done'], ['documents', 'waiting'], ['tax', 'waiting'], ['finance', 'upcoming'], ['payment', 'upcoming']]);
  });
  it('leaves out a check that is off', () => {
    const detail = detailOf({ steps: [step('project', 'done'), step('documents', 'not_used'), step('tax', 'done'), step('finance', 'waiting')] });
    expect(stepsOfRequest(detail).map((s) => s.key)).toEqual(['project', 'tax', 'finance', 'payment']);
  });
  it('a fast track request has the check and the payment only', () => {
    const detail = detailOf({ request: { handling: 'fast_track' }, steps: [step('project', 'done'), step('fast_track', 'waiting')] });
    expect(stepsOfRequest(detail).map((s) => s.key)).toEqual(['fast_track', 'payment']);
  });
  it('the newest row of a step counts, by round and then by opening time', () => {
    const steps = [step('documents', 'returned', { id: 'a', round: 1 }), step('documents', 'done', { id: 'c', round: 2, opened_at: '2026-11-05T00:00:00Z' }), step('documents', 'waiting', { id: 'b', round: 2, opened_at: '2026-11-04T00:00:00Z' })];
    expect(currentSteps(steps).get('documents')?.id).toBe('c');
  });
  it('the payment waits after the approval and is done when nothing is left to pay', () => {
    const steps = [step('finance', 'done', { decided_at: '2026-11-05T00:00:00Z', tax_amount: null }), step('tax', 'done', { tax_type: 'pph23', tax_amount: 20 })];
    const last = (paid: number) => stepsOfRequest(detailOf({ request: { status: 'approved' }, steps, paid_amount: paid })).at(-1)?.state;
    expect(last(0)).toBe('waiting');
    expect(last(1089)).toBe('waiting');
    expect(last(1090)).toBe('done');
  });
  it('the tax of a fast track request is the latest choice, and the request is paid in full with it', () => {
    const chosen = (at: string, withheld_type: string | null, withheld_amount: number) => ({ id: at, kind: 'tax_chosen', at, data: { withheld_type, withheld_amount } }) as never;
    const detail = (paid_amount: number) => detailOf({
      request: { status: 'approved', handling: 'fast_track' }, steps: [step('fast_track', 'done')], paid_amount,
      events: [chosen('2026-11-05T00:00:00Z', 'pph23', 20), chosen('2026-11-06T00:00:00Z', 'pph4_2', 100)],
    });
    expect(decidedTax(detail(0))).toEqual({ type: 'pph4_2', amount: 100 });
    expect(stepsOfRequest(detail(1009)).at(-1)?.state).toBe('waiting');
    expect(stepsOfRequest(detail(1010)).at(-1)?.state).toBe('done');
  });
  it('a cancelled request closes its open steps', () => {
    const detail = detailOf({ request: { status: 'cancelled' }, steps: [step('project', 'cancelled')] });
    expect(stepsOfRequest(detail).map((s) => s.state)).toEqual(['cancelled', 'cancelled', 'cancelled', 'cancelled', 'cancelled']);
  });
});

describe('the step that this person decides', () => {
  it('is the one the read names, and no other waiting step', () => {
    const steps = [step('documents', 'waiting'), step('tax', 'waiting')];
    expect(heldStep(detailOf({ steps, may: { decide_step_id: 's-tax' } }))?.step).toBe('tax');
    expect(heldStep(detailOf({ steps }))).toBeNull();
  });
});

describe('the money of a request', () => {
  it('adds a tax that the amount does not hold, and takes out one that it does', () => {
    expect(requestMoney(detailOf().request)).toEqual({ net: 1000, tax: 110, total: 1110 });
    expect(requestMoney(detailOf({ request: { tax_treatment: 'inclusive', amount: 1110 } }).request)).toEqual({ net: 1000, tax: 110, total: 1110 });
  });
});

describe('what repeats after a returned request is sent again', () => {
  const steps = [step('project', 'done'), step('documents', 'returned'), step('tax', 'cancelled')];
  const none = { fields: {}, replacedDocuments: [] };
  it('keeps the approval of the project while the amount stays', () => {
    const rows = stepsAfterResend(detailOf({ request: { status: 'returned' }, steps }), none);
    expect(rows.map((r) => [r.step, r.repeats])).toEqual([['documents', true], ['tax', true], ['project', false]]);
  });
  it('repeats the project approval and the tax check when the tax of the invoice changes', () => {
    const done = [step('project', 'done'), step('documents', 'done'), step('tax', 'done'), step('finance', 'returned')];
    for (const fields of [{ tax_amount: 9 }, { tax_treatment: 'inclusive' as const }]) {
      const rows = stepsAfterResend(detailOf({ request: { status: 'returned' }, steps: done }), { fields, replacedDocuments: [] });
      expect(rows.map((r) => [r.step, r.repeats])).toEqual([['project', true], ['tax', true], ['finance', true], ['documents', false]]);
    }
  });
  it('repeats the project approval and both checks when the amount changes', () => {
    const done = [step('project', 'done'), step('documents', 'done'), step('tax', 'done'), step('finance', 'returned')];
    const detail = detailOf({ request: { status: 'returned' }, steps: done });
    expect(stepsAfterResend(detail, none).filter((r) => r.repeats).map((r) => r.step)).toEqual(['finance']);
    expect(stepsAfterResend(detail, { ...none, fields: { amount: 900 } }).every((r) => r.repeats)).toBe(true);
  });
  it('repeats the tax check for a tax document only', () => {
    const detail = detailOf({ request: { status: 'returned' }, steps: [step('project', 'done'), step('documents', 'done'), step('tax', 'done'), step('finance', 'returned')] });
    const repeats = (taxDocument: boolean) => stepsAfterResend(detail, { fields: {}, replacedDocuments: [{ name: 'Receipt', tax_document: taxDocument }] }).filter((r) => r.repeats).map((r) => r.step);
    expect(repeats(false)).toEqual(['documents', 'finance']);
    expect(repeats(true)).toEqual(['documents', 'tax', 'finance']);
  });
  it('leaves out a check that is off, and a fast track request repeats its one check', () => {
    expect(stepsAfterResend(detailOf({ request: { status: 'returned' }, steps: [step('project', 'done'), step('documents', 'not_used'), step('tax', 'returned')] }), none).map((r) => r.step)).toEqual(['tax', 'project']);
    expect(stepsAfterResend(detailOf({ request: { status: 'returned', handling: 'fast_track' }, steps: [step('fast_track', 'returned')] }), none).map((r) => r.step)).toEqual(['fast_track']);
  });
});

describe('the address of the step settings', () => {
  it('opens the payment request group of Administration, which holds the card', () => {
    const [path, anchor] = STEP_SETTINGS_PATH.split('#');
    expect(path).toBe('/administration/accounting');
    expect(settingsGroupForHash('accounting', anchor)).toBe('accounting-payment-requests');
  });
});

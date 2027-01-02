import { describe, expect, it } from 'vitest';
import type { PaymentRequestSettings } from '@/src/lib/paymentRequests/contract';
import { settingsOnScreen } from './requestSettings';

const stored: PaymentRequestSettings = {
  enabled: false, ready: true, erp_owned: false, erp_ready: true, number_prefix: 'PP-', number_width: 4, next_number: 1, number_used: null, skip_project_approval: false, documents_check_on: true, tax_check_on: true,
  fast_track_enabled: false, required_documents: [], step_people: { documents: [], tax: [], finance: [] },
};

describe('the settings of payment requests', () => {
  it('shows the stored values and changes nothing', () => expect(settingsOnScreen(stored, {})).toMatchObject({ enabled: false, prefix: 'PP-', width: '4', next: '1', example: 'PP-0001', changes: {}, problem: null }));
  it('sends only what changed', () => expect(settingsOnScreen(stored, { enabled: true, prefix: 'PP-', next: '20' })).toMatchObject({ example: 'PP-0020', changes: { enabled: true, nextNumber: 20 } }));
  it('REQ-37 refuses a first number that is in use', () => {
    const used = { ...stored, next_number: 148, number_used: 147 };
    expect(settingsOnScreen(used, { next: '1' }).problem).toBe('used');
    expect(settingsOnScreen(used, { next: '148' }).problem).toBeNull();
  });
  it.each([[{ width: '0' }, 'width'], [{ width: 'x' }, 'width'], [{ next: '' }, 'next'], [{ next: '0' }, 'next'], [{ prefix: 'P'.repeat(21) }, 'prefix']] as const)('names the field of %o', (draft, problem) => expect(settingsOnScreen(stored, draft).problem).toBe(problem));
});

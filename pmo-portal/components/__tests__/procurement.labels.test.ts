import { describe, it, expect } from 'vitest';
import {
  STATUS_LABEL,
  stageLabelForStatus,
  toastStateLabel,
} from '../procurement';
import en from '../../public/locales/en/status.json';
import id from '../../public/locales/id/status.json';
import { statusLabel, type StatusTranslate } from '@/src/lib/status/statusMap';
import type { ProcurementStatus } from '@/src/lib/db/procurementLifecycle';

// ---------------------------------------------------------------------------
// AC-IXD-PROC-001 — one canonical label per state across button / badge / toast
// / stepper (IxD #13). The canonical label map is the single source of truth:
// the badge label, the toast state-label, and the button verb that reaches a
// state all resolve from the SAME per-status canonical noun — they cannot drift
// because they read one map (no inline literals).
// ---------------------------------------------------------------------------

const s = (v: string) => v as ProcurementStatus;
const translate = (catalogue: typeof en): StatusTranslate => (key, fallback) =>
  (catalogue.procurement as Record<string, string>)[key.replace('status:procurement.', '')] ?? fallback;

describe('AC-IXD-PROC-001: one canonical procurement label per state', () => {
  it('AC-IXD-PROC-001: every status has exactly one canonical user-facing label', () => {
    const statuses = [
      'Draft',
      'Requested',
      'Approved',
      'Vendor Quoted',
      'Quote Selected',
      'Ordered',
      'Received',
      'Vendor Invoiced',
      'Paid',
      'Rejected',
      'Cancelled',
    ] as const;
    for (const st of statuses) {
      expect(typeof STATUS_LABEL[st]).toBe('string');
      expect(STATUS_LABEL[st].length).toBeGreaterThan(0);
    }
  });

  it('AC-IXD-PROC-001: the badge label IS the canonical label for the state', () => {
    // The pill text the user reads is the one canonical noun for that state.
    expect(stageLabelForStatus(s('Requested'))).toBe(STATUS_LABEL.Requested);
    expect(stageLabelForStatus(s('Approved'))).toBe(STATUS_LABEL.Approved);
    expect(stageLabelForStatus(s('Vendor Quoted'))).toBe(STATUS_LABEL['Vendor Quoted']);
    expect(stageLabelForStatus(s('Quote Selected'))).toBe(STATUS_LABEL['Quote Selected']);
    expect(stageLabelForStatus(s('Ordered'))).toBe(STATUS_LABEL.Ordered);
    expect(stageLabelForStatus(s('Paid'))).toBe(STATUS_LABEL.Paid);
    expect(stageLabelForStatus(s('Rejected'))).toBe(STATUS_LABEL.Rejected);
  });

  it('AC-IXD-PROC-001: the success-toast state-label IS the canonical label', () => {
    // The toast that confirms "Moved to <state>" names the SAME noun the badge
    // will show — not the raw enum value (so badge + toast never disagree).
    expect(toastStateLabel(s('Requested'), translate(en))).toBe('Requested');
    expect(toastStateLabel(s('Vendor Quoted'), translate(en))).toBe('Supplier quote');
    expect(toastStateLabel(s('Ordered'), translate(en))).toBe('Purchase order');
    expect(toastStateLabel(s('Paid'), translate(en))).toBe('Paid');
  });

  it('AC-IXD-PROC-001: badge label === toast label for every reachable state (no drift)', () => {
    const reachable = [
      'Requested',
      'Approved',
      'Vendor Quoted',
      'Quote Selected',
      'Ordered',
      'Received',
      'Vendor Invoiced',
      'Paid',
    ] as const;
    for (const st of reachable) {
      // The badge (StatusPill) reads the status vocabulary; the toast must read the same word in each language.
      for (const catalogue of [en, id]) expect(toastStateLabel(s(st), translate(catalogue))).toBe(statusLabel('procurement', st, translate(catalogue)));
    }
  });

  it('#3090: the toast names the step in Bahasa, not from the English table', () => {
    expect(toastStateLabel(s('Vendor Quoted'), translate(id))).toBe('Penawaran supplier');
    expect(toastStateLabel(s('Ordered'), translate(id))).toBe('Pesanan pembelian');
  });

});

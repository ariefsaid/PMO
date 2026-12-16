import { beforeEach, describe, expect, it } from 'vitest';
import { EMPTY_SITE_REPORT_FORM } from './siteReportForm';
import {
  SITE_REPORT_DRAFT_MAX_AGE_MS, clearNewReportRequestId, clearSiteReportDraft, loadSiteReportDraft, newReportRequestId, saveSiteReportDraft,
} from './siteReportDraftStore';

const a = { orgId: 'o1', userId: 'u1', reportId: 'r1' };
const form = { ...EMPTY_SITE_REPORT_FORM, note: 'typed on site' };

beforeEach(() => window.localStorage.clear());

describe('site report device draft', () => {
  it('keeps what was typed and gives it back for the same org, user and report only', () => {
    saveSiteReportDraft(a, { form, baseSig: 's' }, 1000);
    expect(loadSiteReportDraft(a, 1000)?.form.note).toBe('typed on site');
    expect(loadSiteReportDraft({ ...a, userId: 'u2' }, 1000)).toBeNull();
    expect(loadSiteReportDraft({ ...a, orgId: 'o2' }, 1000)).toBeNull();
    expect(loadSiteReportDraft({ ...a, reportId: 'r2' }, 1000)).toBeNull();
  });

  it('clearing one report leaves an unrelated draft intact', () => {
    const b = { ...a, reportId: 'r2' };
    saveSiteReportDraft(a, { form, baseSig: 's' });
    saveSiteReportDraft(b, { form: { ...form, note: 'other' }, baseSig: 's' });
    clearSiteReportDraft(a);
    expect(loadSiteReportDraft(a)).toBeNull();
    expect(loadSiteReportDraft(b)?.form.note).toBe('other');
  });

  it('drops an expired or malformed copy instead of offering it', () => {
    saveSiteReportDraft(a, { form, baseSig: 's' }, 0);
    expect(loadSiteReportDraft(a, SITE_REPORT_DRAFT_MAX_AGE_MS + 1)).toBeNull();
    window.localStorage.setItem('pmo:dsr:v1:draft:o1:u1:r1', '{"form":{"note":1},"baseSig":"s","savedAt":1}');
    expect(loadSiteReportDraft(a, 2)).toBeNull();
    window.localStorage.setItem('pmo:dsr:v1:draft:o1:u1:r1', 'not json');
    expect(loadSiteReportDraft(a, 2)).toBeNull();
  });
});

describe('start-report request id', () => {
  const s = { orgId: 'o1', userId: 'u1', workOrderId: 'w1', workDate: '2026-12-16' };
  it('is the same on a retry, even in a new dialog, until the create worked', () => {
    const first = newReportRequestId(s);
    expect(newReportRequestId(s)).toBe(first);
    clearNewReportRequestId(s);
    expect(newReportRequestId(s)).not.toBe(first);
  });
  it('differs by work order and date, so each intended report has its own', () => {
    expect(newReportRequestId({ ...s, workDate: '2026-12-15' })).not.toBe(newReportRequestId(s));
    expect(newReportRequestId({ ...s, workOrderId: 'w2' })).not.toBe(newReportRequestId(s));
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import { clearAllFormDrafts } from '@/src/lib/formDraft/store';
import { EMPTY_SITE_REPORT_FORM } from './siteReportForm';
import {
  SITE_REPORT_DRAFT_MAX_AGE_MS, clearNewReportRequestId, clearSiteReportDraft, loadSiteReportDraft, newReportRequestId, saveSiteReportDraft,
  clearNewReportChoices, loadNewReportChoices, saveNewReportChoices,
} from './siteReportDraftStore';

const a = { orgId: 'o1', userId: 'u1', reportId: 'r1' };
const form = { ...EMPTY_SITE_REPORT_FORM, note: 'typed on site' };

beforeEach(() => window.localStorage.clear());

describe('site report device draft', () => {
  it('F2 a draft stored before the release loads, and one with a foreman keeps it', () => {
    saveSiteReportDraft(a, { form, baseSig: 's', baseRevision: null }, 1000);
    expect(loadSiteReportDraft(a, 1000)?.form.foremanPersonId).toBeUndefined();
    saveSiteReportDraft(a, { form: { ...form, foremanPersonId: 'f1' }, baseSig: 's', baseRevision: null }, 1000);
    expect(loadSiteReportDraft(a, 1000)?.form.foremanPersonId).toBe('f1');
    window.localStorage.setItem(Object.keys(window.localStorage)[0], JSON.stringify({ form: { ...form, foremanPersonId: 5 }, baseSig: 's', baseRevision: null, savedAt: 1000 }));
    expect(loadSiteReportDraft(a, 1000)).toBeNull();
  });

  it('Offline draft: the standard fields and the column values of a line are stored on the device and read back', () => {
    const typed = { ...form, progress: [{ id: 'a', workOrderLineId: 'l1', subStage: '', quantity: '5', subArea: 'Bengkel B', scopeOfWork: 'Pemasangan', remark: 'Hujan', extra: { c1: '6', c2: 'Butt' } }] };
    saveSiteReportDraft(a, { form: typed, baseSig: 's', baseRevision: 'rev' }, 1000);
    expect(loadSiteReportDraft(a, 1000)?.form.progress).toEqual(typed.progress);
  });

  it('Offline draft: a draft stored before the release, with lines that carry none of them, still loads', () => {
    saveSiteReportDraft(a, { form: { ...form, progress: [{ workOrderLineId: 'l1', subStage: '', quantity: '5' }] }, baseSig: 's', baseRevision: null }, 1000);
    expect(loadSiteReportDraft(a, 1000)?.form.progress[0]).not.toHaveProperty('extra');
  });

  it('F2 the retry id of a create is kept apart for each foreman, and the key without a foreman is the one from before', () => {
    const base = { orgId: 'o1', userId: 'u1', workOrderId: 'w1', workDate: '2026-01-01' };
    const none = newReportRequestId(base);
    const one = newReportRequestId({ ...base, foremanPersonId: 'f1' });
    const two = newReportRequestId({ ...base, foremanPersonId: 'f2' });
    expect(new Set([none, one, two]).size).toBe(3);
    expect(newReportRequestId({ ...base, foremanPersonId: 'f1' })).toBe(one);
    expect(newReportRequestId({ ...base, foremanPersonId: null })).toBe(none);
    expect(Object.keys(window.localStorage).some((k) => k.endsWith(':w1:2026-01-01'))).toBe(true);
  });

  it('keeps what was typed and gives it back for the same org, user and report only', () => {
    saveSiteReportDraft(a, { form, baseSig: 's', baseRevision: null }, 1000);
    expect(loadSiteReportDraft(a, 1000)?.form.note).toBe('typed on site');
    expect(loadSiteReportDraft({ ...a, userId: 'u2' }, 1000)).toBeNull();
    expect(loadSiteReportDraft({ ...a, orgId: 'o2' }, 1000)).toBeNull();
    expect(loadSiteReportDraft({ ...a, reportId: 'r2' }, 1000)).toBeNull();
  });

  it('clearing one report leaves an unrelated draft intact', () => {
    const b = { ...a, reportId: 'r2' };
    saveSiteReportDraft(a, { form, baseSig: 's', baseRevision: null });
    saveSiteReportDraft(b, { form: { ...form, note: 'other' }, baseSig: 's', baseRevision: null });
    clearSiteReportDraft(a);
    expect(loadSiteReportDraft(a)).toBeNull();
    expect(loadSiteReportDraft(b)?.form.note).toBe('other');
  });

  it('a sign-out removes the report copy and the kept Start report choices (#3570)', () => {
    saveSiteReportDraft(a, { form, baseSig: 's', baseRevision: null });
    saveNewReportChoices(a, { projectId: 'p1', project: null, workOrderId: 'w1', workDate: '2026-12-01', crewId: null, personId: '' });
    clearAllFormDrafts();
    expect(loadSiteReportDraft(a)).toBeNull();
    expect(loadNewReportChoices(a)).toBeNull();
    expect(window.localStorage).toHaveLength(0);
  });

  it('drops an expired or malformed copy instead of offering it', () => {
    saveSiteReportDraft(a, { form, baseSig: 's', baseRevision: null }, 0);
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

describe('start dialog choices (#3570)', () => {
  const who = { orgId: 'o1', userId: 'u1' };
  const choices = { projectId: 'p1', project: null, workOrderId: 'w1', workDate: '2026-12-15', crewId: null, personId: 'x' };
  it('keeps the choices per organisation and user, and clears them', () => {
    saveNewReportChoices(who, choices);
    expect(loadNewReportChoices(who)).toEqual(choices);
    expect(loadNewReportChoices({ orgId: 'o1', userId: 'u2' })).toBeNull();
    expect(loadNewReportChoices({ orgId: 'o2', userId: 'u1' })).toBeNull();
    clearNewReportChoices(who);
    expect(loadNewReportChoices(who)).toBeNull();
  });
  it('drops choices older than the draft limit and a record that is damaged', () => {
    saveNewReportChoices(who, choices, 0);
    expect(loadNewReportChoices(who, SITE_REPORT_DRAFT_MAX_AGE_MS + 1)).toBeNull();
    window.localStorage.setItem('pmo:dsr:v1:new-choices:o1:u1', '{"projectId":5}');
    expect(loadNewReportChoices(who)).toBeNull();
  });
  it('a saved draft keeps the revision it was based on', () => {
    saveSiteReportDraft(a, { form, baseSig: 's', baseRevision: 'rev-1' });
    expect(loadSiteReportDraft(a)?.baseRevision).toBe('rev-1');
  });
});

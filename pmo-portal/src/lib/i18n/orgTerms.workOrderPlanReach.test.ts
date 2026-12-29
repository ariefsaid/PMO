/** AC-TR-004 (#2799): work-order plan is a nameable term, and the billing step, stock transfer and daily target texts that
 *  spelled their term in a form the rewriter cannot match now follow a rename. Binds the shipped catalogues on disk and
 *  the shipped rewriter/plugin. */
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import i18next from 'i18next';
import { orgTermsPlugin } from './index';
import { applyOrgTerms, setOrgTerms, shippedTerm, type OrgTerms, type TermKey } from './orgTerms';

type Lang = 'en' | 'id';
const ROOT = resolve(__dirname, '../../../..');
const catalogue = (lang: Lang, ns: string) =>
  JSON.parse(readFileSync(resolve(ROOT, `pmo-portal/public/locales/${lang}/${ns}.json`), 'utf8')) as Record<string, unknown>;

async function screen(lang: Lang, ns: string) {
  const inst = i18next.createInstance();
  await inst.use(orgTermsPlugin).init({
    lng: lang, fallbackLng: 'en', ns: [ns, 'common'], defaultNS: ns,
    resources: { en: { [ns]: catalogue('en', ns), common: catalogue('en', 'common') }, id: { [ns]: catalogue('id', ns), common: catalogue('id', 'common') } },
  });
  return inst;
}

function leaves(node: unknown, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  if (typeof node === 'string') out[prefix] = node;
  else if (node && typeof node === 'object') for (const [key, value] of Object.entries(node)) leaves(value, prefix ? `${prefix}.${key}` : key, out);
  return out;
}

const rename = (lang: Lang, key: TermKey, singular: string, plural = singular): OrgTerms => ({ [lang]: { [key]: { singular, plural } } });

afterEach(() => setOrgTerms({}));

describe('AC-TR-004 work-order plan is a nameable term', () => {
  it('shows the wording the screens use as its default', () => {
    expect(shippedTerm('en', 'workOrderPlan')).toEqual({ singular: 'work-order plan', plural: 'work-order plans' });
    expect(shippedTerm('id', 'workOrderPlan')).toEqual({ singular: 'rencana perintah kerja', plural: 'rencana perintah kerja' });
  });

  it('a rename reaches every English screen that names it', async () => {
    const [sections, cost, refusals] = await Promise.all([screen('en', 'workOrderSections'), screen('en', 'workOrderCost'), screen('en', 'refusals')]);
    setOrgTerms(rename('en', 'workOrderPlan', 'job budget', 'job budgets'));
    expect(sections.t('materials.planFailed')).toBe('The job budget could not be loaded.');
    expect(sections.t('materials.headroom', { plan: 5, sections: 'sections', other: 2, room: 3 })).toBe('Job budget 5; planned on other sections 2; room 3');
    expect(cost.t('categories.subline')).toBe("Your organisation's cost kinds for job budgets");
    expect(refusals.t('WOS_ALLOCATION_CAP')).toBe('Above the job budget');
  });

  it('a rename reaches every Indonesian screen that names it, the refusals included', async () => {
    const [sections, cost, refusals, pva] = await Promise.all([screen('id', 'workOrderSections'), screen('id', 'workOrderCost'), screen('id', 'refusals'), screen('id', 'workOrderPva')]);
    setOrgTerms(rename('id', 'workOrderPlan', 'anggaran pekerjaan'));
    expect(sections.t('materials.planFailed')).toBe('Anggaran pekerjaan tidak dapat dimuat.');
    expect(cost.t('categories.subline')).toBe('Jenis biaya organisasi Anda untuk anggaran pekerjaan');
    expect(refusals.t('WOS_ALLOCATION_CAP')).toBe('Melebihi anggaran pekerjaan');
    expect(refusals.t('WOS_ALLOCATION_CAP_detail', { total: 9, plan: 5 })).toBe('Jumlah rencana akan menjadi 9 terhadap anggaran pekerjaan sebesar 5.');
    expect(pva.t('nothingYet')).toContain('Buat anggaran pekerjaan untuk membandingkan');
  });

  it('an organisation that renames only the work order still sees its word inside the Indonesian plan name', async () => {
    const refusals = await screen('id', 'refusals');
    setOrgTerms(rename('id', 'workOrder', 'SPK'));
    expect(refusals.t('WOS_ALLOCATION_CAP')).toBe('Melebihi rencana SPK');
  });
});

describe('AC-TR-004 texts that spelled a term in a form a rename missed', () => {
  it('a renamed billing step reaches the checklist setting', async () => {
    const steps = await screen('en', 'billingSteps');
    setOrgTerms(rename('en', 'billingStep', 'claim stage', 'claim stages'));
    expect(steps.t('settings.workOrderChecklist.summary')).toMatch(/^Lets claim stage runners add/);
    expect(steps.t('settings.workOrderChecklist.helper')).toMatch(/^When on, claim stage runners can add/);
  });

  it('a renamed stock transfer reaches the Indonesian waiting list heading', async () => {
    const waiting = await screen('id', 'waitingList');
    setOrgTerms(rename('id', 'stockTransfer', 'pindah gudang'));
    expect(waiting.t('heading.transfer_receipt', { count: 2 })).toBe('Pindah gudang untuk diterima (2)');
  });

  it('every revenue plan text that names the daily target in English also names it in Indonesian', () => {
    const [en, id] = [leaves(catalogue('en', 'workOrderRevenuePlan')), leaves(catalogue('id', 'workOrderRevenuePlan'))];
    const follows = (lang: Lang, text: string) => applyOrgTerms(text, lang, rename(lang, 'dailyTarget', 'xyz')) !== text;
    const named = Object.keys(en).filter((key) => follows('en', en[key]));
    expect(named.length).toBeGreaterThan(5);
    expect(named.filter((key) => !follows('id', id[key]))).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { createInstance } from 'i18next';
import enPva from '../../public/locales/en/workOrderPva.json';
import idPva from '../../public/locales/id/workOrderPva.json';
import { countNounKey } from './workOrderCostView';
import type { CostAmountLine } from './workOrderPlanVsActual';

const items = (...sources: CostAmountLine['source'][]) => sources.map((source) => ({ source }));

const words = async (lng: 'en' | 'id', key: string, count: number) => {
  const i18n = createInstance();
  await i18n.init({ lng, resources: { en: { workOrderPva: enPva }, id: { workOrderPva: idPva } }, ns: ['workOrderPva'], defaultNS: 'workOrderPva', interpolation: { escapeValue: false } });
  return i18n.t(`categories.count.${key}`, { count });
};

describe('count noun follows the kind of the cost lines', () => {
  it.each([
    ['equipment_usage', 'equipment', 3, '3 machines', '3 alat'],
    ['vendor_bill', 'invoice', 6, '6 invoices', '6 invoice'],
    ['stock_document', 'material', 24, '24 items', '24 barang'],
    ['timesheet_entry', 'labour', 41, '41 people', '41 orang'],
    ['expense_claim', 'claims', 3, '3 claims', '3 klaim'],
  ] as const)('%s reads as %s', async (source, key, count, en, id) => {
    expect(countNounKey(items(source, source))).toBe(key);
    expect(await words('en', key, count)).toBe(en);
    expect(await words('id', key, count)).toBe(id);
  });

  it('uses the English singular for one', async () => {
    expect(await words('en', 'equipment', 1)).toBe('1 machine');
    expect(await words('en', 'labour', 1)).toBe('1 person');
    expect(await words('en', 'invoice', 1)).toBe('1 invoice');
    expect(await words('en', 'claims', 1)).toBe('1 claim');
    expect(await words('en', 'material', 1)).toBe('1 item');
  });

  it('keeps plain "item" when a category mixes kinds', async () => {
    expect(countNounKey(items('vendor_bill', 'expense_claim'))).toBe('other');
    expect(await words('en', 'other', 2)).toBe('2 items');
    expect(await words('id', 'other', 2)).toBe('2 item');
  });
});

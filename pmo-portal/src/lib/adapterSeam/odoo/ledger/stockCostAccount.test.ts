import { describe, expect, it } from 'vitest';
import { bindCall } from '../client.ts';
import { createFakeOdoo } from '../fakeOdoo.ts';
import type { DirectoryRow } from '../kinds.ts';
import { resolveStockCostAccounts } from './stockCostAccount.ts';

const row = (id: string, general: string | null, product: string): DirectoryRow => ({
  external_id: id, code: null, name: 'WH/OUT/1', parent_external_id: null, active: true, source_write_date: '2026-11-14 08:00:00',
  attrs: { analytic_account_id: '600', general_account_id: general, product_id: product, company_id: '1', unit_amount: '1', debit: '10.00', credit: '0.00', date: '2026-11-14' },
});

function odoo() {
  const fake = createFakeOdoo({ key: 'k' });
  fake.seed('product.product', [
    { id: 77, name: 'Cement', property_account_expense_id: [520, '5200 Materials'], categ_id: [5, 'All'] },
    { id: 78, name: 'Cable', property_account_expense_id: false, categ_id: [5, 'All'] },
    { id: 79, name: 'Sand', property_account_expense_id: false, categ_id: [6, 'Bare'] },
  ]);
  fake.seed('product.category', [
    { id: 5, name: 'All', property_account_expense_categ_id: [530, '5300 Site costs'] },
    { id: 6, name: 'Bare', property_account_expense_categ_id: false },
  ]);
  const models: string[] = [];
  const call = bindCall({ baseUrl: 'https://odoo.example.test', apiKey: 'k', database: 'db1',
    fetchImpl: ((input: Parameters<typeof fetch>[0], init?: RequestInit) => { models.push(String(input).split('/json/2/')[1] ?? String(input)); return fake.fetch(input, init); }) as typeof fetch });
  return { call, models };
}
const codes = new Map([['510', '5100'], ['520', '5200'], ['530', '5300']]);

describe('issued material account (#2282 D6, AC-IMC-001)', () => {
  it('uses the analytic line\'s own account when the directory has it, without reading products', async () => {
    const o = odoo();
    expect([...(await resolveStockCostAccounts(o.call, [row('1', '510', '77')], codes)).accounts]).toEqual([['1', '5100']]);
    expect(o.models).toEqual([]);
  });

  it('falls back to the product\'s expense account, then its category\'s', async () => {
    const o = odoo();
    const out = await resolveStockCostAccounts(o.call, [row('1', null, '77'), row('2', null, '78'), row('3', null, '77')], codes);
    expect(Object.fromEntries(out.accounts)).toEqual({ 1: '5200', 2: '5300', 3: '5200' });
  });

  it('reads products once per page, not once per line', async () => {
    const o = odoo();
    await resolveStockCostAccounts(o.call, [row('1', null, '77'), row('2', null, '77'), row('3', null, '78')], codes);
    expect(o.models.filter((m) => m.startsWith('product.product'))).toHaveLength(1);
  });

  it('#1507 holds only the line whose account is not mirrored or not found, by product name, and places the others', async () => {
    const o = odoo();
    const out = await resolveStockCostAccounts(o.call, [row('1', '999', '77'), row('2', null, '79'), row('3', null, '77')], codes);
    expect([...out.accounts]).toEqual([['3', '5200']]);
    expect([...out.held]).toEqual([['1', 'Cement'], ['2', 'Sand']]);
    expect([...(await resolveStockCostAccounts(o.call, [row('1', null, '77')], new Map())).held]).toEqual([['1', 'Cement']]);
  });

  describe('#2340 lines that wait for their product', () => {
    const withGravel = () => {
      const fake = createFakeOdoo({ key: 'k' });
      fake.seed('product.product', [
        { id: 77, name: 'Cement', property_account_expense_id: [520, '5200 Materials'], categ_id: false },
        { id: 79, name: 'Sand', property_account_expense_id: false, categ_id: [6, 'Bare'] },
        { id: 80, name: 'Gravel', property_account_expense_id: false, categ_id: false },
        { id: 81, name: '', property_account_expense_id: false, categ_id: false },
      ]);
      fake.seed('product.category', [{ id: 6, name: 'Bare', property_account_expense_categ_id: false }]);
      return bindCall({ baseUrl: 'https://odoo.example.test', apiKey: 'k', database: 'db1', fetchImpl: fake.fetch });
    };

    it('sets aside only the lines of a product with neither a category nor an expense account, and places the others', async () => {
      const out = await resolveStockCostAccounts(withGravel(), [row('1', null, '77'), row('2', null, '80'), row('3', '510', '80'), row('4', null, '81')], codes);
      expect(Object.fromEntries(out.accounts)).toEqual({ 1: '5200', 3: '5100' });
      expect(Object.fromEntries(out.held)).toEqual({ 2: 'Gravel', 4: 'product 81' });
    });

    it.each([
      ['a category that has no expense account', row('1', null, '79'), codes, 'Sand'],
      ['a product Odoo did not return', row('1', null, '99'), codes, 'product 99'],
      ['an account PMO has not mirrored', row('1', null, '77'), new Map<string, string>(), 'Cement'],
    ])('also sets aside %s', async (_what, line, known, name) => {
      expect(Object.fromEntries((await resolveStockCostAccounts(withGravel(), [line, row('2', null, '80')], known)).held)).toEqual({ 1: name, 2: 'Gravel' });
    });
  });
});

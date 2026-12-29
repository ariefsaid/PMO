/**
 * #2282 D6: which GL account an issued-material cost lands on, and so which budget category (budget_category_account_map). The analytic
 * line's own account when it has one; else the product's expense account, else its category's. An account the directory has not mirrored,
 * or no account at all, holds that line alone (#1507, #2340): a cost is never stored where no category can find it, and the others go on.
 * One `product.product` read per page, and one `product.category` read only when a product falls back to its category.
 */
import type { OdooCall } from '../client.ts';
import type { DirectoryRow } from '../kinds.ts';
import { CATEGORY_EXPENSE_FIELDS, m2o, PRODUCT_EXPENSE_FIELDS, type StockCostAttrs } from './stockCostFeed.ts';

/** `accounts`: analytic line id → account code. `held`: analytic line id → product name (cut to 120 characters) of the lines without one. */
export interface StockCostAccounts { accounts: Map<string, string>; held: Map<string, string> }

const m2oId = (v: unknown): string | null => m2o(v) ?? null;

/** Every row of the page is in exactly one of the two maps. */
export async function resolveStockCostAccounts(call: OdooCall, rows: readonly DirectoryRow[], codes: ReadonlyMap<string, string>): Promise<StockCostAccounts> {
  const out = new Map<string, string>(), held = new Map<string, string>();
  const needProduct: DirectoryRow[] = [];
  for (const r of rows) {
    const general = (r.attrs as unknown as StockCostAttrs).general_account_id;
    const code = general === null ? undefined : codes.get(general);
    // A line on an account of its own that is not mirrored reads its product only for the name.
    if (code) out.set(r.external_id, code); else needProduct.push(r);
  }
  if (needProduct.length > 0) {
    const productIds = [...new Set(needProduct.map((r) => Number((r.attrs as unknown as StockCostAttrs).product_id)))];
    const products = await call<Array<Record<string, unknown>>>('product.product', 'read', { ids: productIds, fields: PRODUCT_EXPENSE_FIELDS, context: { active_test: false } });
    const productExpense = new Map<string, string | null>();
    const productCategory = new Map<string, string | null>();
    const productName = new Map<string, string>();
    for (const p of products) {
      if (typeof p.name === 'string' && p.name !== '') productName.set(String(p.id), p.name.slice(0, 120));
      productExpense.set(String(p.id), m2oId(p.property_account_expense_id));
      productCategory.set(String(p.id), m2oId(p.categ_id));
    }
    const categoryIds = [...new Set(needProduct.flatMap((r) => {
      const pid = (r.attrs as unknown as StockCostAttrs).product_id;
      const cat = productCategory.get(pid);
      return productExpense.get(pid) ? [] : cat ? [Number(cat)] : [];
    }))];
    const categoryExpense = new Map<string, string | null>();
    if (categoryIds.length > 0) {
      const cats = await call<Array<Record<string, unknown>>>('product.category', 'read', { ids: categoryIds, fields: CATEGORY_EXPENSE_FIELDS });
      for (const c of cats) categoryExpense.set(String(c.id), m2oId(c.property_account_expense_categ_id));
    }
    for (const r of needProduct) {
      const { product_id: pid, general_account_id: general } = r.attrs as unknown as StockCostAttrs;
      const account = general ?? productExpense.get(pid) ?? categoryExpense.get(productCategory.get(pid) ?? '') ?? null;
      const code = account ? codes.get(account) : undefined;
      if (code) out.set(r.external_id, code); else held.set(r.external_id, productName.get(pid) ?? `product ${pid}`);
    }
  }
  return { accounts: out, held };
}

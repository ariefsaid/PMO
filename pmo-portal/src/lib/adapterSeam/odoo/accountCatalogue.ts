/** The Odoo company's chart as posting-account choices (#1507). An account is named by its code, as the ledger lines and the account map are. */
import type { BudgetPostingAccount } from '../../budget/categoryAccountMap.ts';
import type { OdooCall } from './client.ts';
import { companyDomain, KIND_SPECS, parsePage } from './kinds.ts';

const PAGE_SIZE = 500;
const ROOT_TYPES = { asset: 'Asset', liability: 'Liability', equity: 'Equity', income: 'Income', expense: 'Expense' } as const;

export interface OdooAccountRow { code: string | null; name: string; active: boolean; attrs: unknown }

/** Odoo has no parent accounts: its "Cost of Revenue" type is what marks a direct cost. An account without a code cannot be matched, so it is left out. */
export function toPostingAccounts(rows: readonly OdooAccountRow[]): BudgetPostingAccount[] {
  return rows.flatMap((row) => {
    if (!row.code) return [];
    const type = String((row.attrs as { account_type?: unknown } | null)?.account_type ?? '');
    return [{
      account: row.code, accountName: row.name, accountNumber: row.code,
      parentAccount: type === 'expense_direct_cost' ? 'Direct cost' : null,
      rootType: ROOT_TYPES[type.split('_')[0] as keyof typeof ROOT_TYPES] ?? '',
      isGroup: false, disabled: !row.active,
    }];
  });
}

/** Every account of the company, read from Odoo itself. */
export async function listOdooAccounts(call: OdooCall, companyId: number): Promise<BudgetPostingAccount[]> {
  const spec = KIND_SPECS.account;
  const out: OdooAccountRow[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const page = await call<unknown>(spec.model, 'search_read', { domain: companyDomain(spec, companyId), fields: spec.fields, offset, limit: PAGE_SIZE, order: 'id asc' });
    if (!Array.isArray(page)) throw new Error('Odoo account chart is unavailable');
    out.push(...parsePage(spec, page).rows);
    if (page.length < PAGE_SIZE) return toPostingAccounts(out);
  }
}

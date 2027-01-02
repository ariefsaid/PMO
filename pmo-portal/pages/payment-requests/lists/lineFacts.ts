import { useTranslation } from 'react-i18next';
import { isBuiltInRoleKey } from '@/src/auth/builtInRoles';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { useRoleLabels } from '@/src/hooks/useRoleLabels';
import type { UserRole } from '@/src/lib/db/adminUsers';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import type { PayableFacts } from '@/src/lib/paymentRequests/contract';
import { daysInclusive } from '@/src/lib/reports/months';

/** What a list, its picker and its phone cards say about one bill or claim. */

/** "10 days": whole days since the invoice date, in the organisation's day. */
export function useLineAge(): (line: Pick<PayableFacts, 'invoice_date'>) => string {
  const { t } = useTranslation('paymentLists');
  const today = useOrgToday();
  return (line) => (line.invoice_date ? t('days', { count: Math.max(0, daysInclusive(line.invoice_date.slice(0, 10), today) - 1) }) : '');
}

/**
 * "Supplier · PR-12", or "Person · Expense claim". When more bills of one purchase stand in the same rows, each shows its own invoice
 * number, because the purchase number would be the same on each.
 */
export function useLineParty(rows: readonly PayableFacts[]): (line: PayableFacts) => string {
  const { t } = useTranslation('paymentLists');
  const bills = new Map<string, number>();
  for (const { procurement_id: purchase } of rows) if (purchase) bills.set(purchase, (bills.get(purchase) ?? 0) + 1);
  return (line) => {
    const shared = (bills.get(line.procurement_id ?? '') ?? 0) > 1;
    const number = line.source_kind === 'claim' ? t('claim') : (shared && line.invoice_number) || line.request_number || line.procurement_code || line.invoice_number;
    return [line.payee_name, number].filter(Boolean).join(' · ');
  };
}

/** The name of a decider's job role. A person without a built-in role has the name of the access level. */
export function useDeciderRoleName(): (role: string) => string {
  const builtIn = useBuiltInRoleName();
  const { label } = useRoleLabels();
  return (role) => (isBuiltInRoleKey(role) ? builtIn(role) : label(role as UserRole));
}

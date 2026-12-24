import { useMemo } from 'react';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { useFxOrgDay } from '@/src/hooks/useFxOrgDay';
import { useProcurements } from '@/src/hooks/useProcurements';
import { useIncomingPayments, useSalesInvoices } from '@/src/hooks/useRevenue';
import { buildFinancePosition } from '@/src/lib/finance/financePosition';

/** Reads the vendor-invoiced purchases under the key Payables shares, so moving between the two screens fetches them once. */
export function useFinancePosition(enabled = true, opts?: { purchases?: boolean }) {
  // #3180: the client side (overdue, ageing) needs no purchase rows; a screen that shows none of the supplier side passes `purchases: false`
  // so the organisation's purchase list is not read for it. Its pending and error say nothing about a list that was never asked for.
  const purchases = opts?.purchases !== false;
  const { currentUser } = useAuth();
  const may = usePermission();
  const invoices = useSalesInvoices(undefined, { enabled, unsettled: true });
  const payments = useIncomingPayments(undefined, enabled);
  // Shared-details select: the supplier invoice and payment rows behind the unpaid balance.
  // buildFinancePosition keeps only vendor-invoiced purchases as payables, so only those are read (the same list, key and rows as Payables).
  const procurements = useProcurements({ lean: true, status: 'Vendor Invoiced', enabled: enabled && purchases });
  const orgDay = useFxOrgDay(enabled);

  const position = useMemo(() => buildFinancePosition({
    invoices: invoices.data ?? [],
    payments: payments.data ?? [],
    procurements: procurements.data ?? [],
    today: orgDay.day,
    currentUserId: currentUser?.id,
    canApproveDraft: (invoice) => may('submit_sales_invoice', 'salesInvoice', {
      currentUserId: currentUser?.id,
      record: { author_id: invoice.author_user_id, author_ids: invoice.author_user_ids },
    }),
  }), [invoices.data, payments.data, procurements.data, orgDay.day, currentUser?.id, may]);

  return {
    position,
    today: orgDay.day,
    invoicesPending: invoices.isPending,
    invoicesError: invoices.isError,
    paymentsPending: payments.isPending,
    paymentsError: payments.isError,
    procurementsPending: purchases && procurements.isPending,
    procurementsError: purchases && procurements.isError,
    orgDayPending: orgDay.isPending,
    orgDayError: orgDay.isError,
    isPending: invoices.isPending || payments.isPending || (purchases && procurements.isPending) || orgDay.isPending,
    isError: invoices.isError || payments.isError || (purchases && procurements.isError) || orgDay.isError,
    retry: () => {
      void invoices.refetch();
      void payments.refetch();
      if (purchases) void procurements.refetch();
      orgDay.retry();
    },
  };
}

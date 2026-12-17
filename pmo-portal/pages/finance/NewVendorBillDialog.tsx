import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { Combobox } from '@/src/components/blocks/fields';
import { useProcurements } from '@/src/hooks/useProcurements';

import { canRecordBillAtStatus } from '@/src/lib/procurement/mainAction';

/**
 * "New vendor bill" from the payables list: pick the purchase the bill belongs to, then the purchase page opens its
 * supplier-bill form (the same form the purchase's own page uses, with its hold and exception notes). The picker only
 * narrows the choice; the database decides whether the bill can be recorded.
 */
export const NewVendorBillDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const purchases = useProcurements({ lean: true });
  const [purchaseId, setPurchaseId] = useState<string | null>(null);
  const options = useMemo(() => (purchases.data ?? [])
    .filter((p) => canRecordBillAtStatus(p.status))
    .map((p) => ({
      value: p.id,
      label: p.code ?? p.title,
      sub: [p.code ? p.title : null, p.vendor?.name].filter(Boolean).join(' · ') || undefined,
      searchTerms: [p.title, p.code ?? '', p.vendor?.name ?? ''],
    })), [purchases.data]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchaseId) return;
    navigate(`/procurement/${purchaseId}/timeline?record=invoice`, { state: { recordContext: { origin: 'finance-payables' } } });
    onClose();
  };
  return (
    <EntityFormModal open title={t('financeHub:hub.newVendorBill.title', 'New vendor bill')}
      submitLabel={t('financeHub:hub.newVendorBill.continue', 'Continue to the bill')} onSubmit={submit} onClose={onClose}
      submitDisabled={!purchaseId}>
      <Combobox searchSurface="purchase-picker" module="finance" id="new-vendor-bill-purchase" label={t('financeHub:hub.newVendorBill.purchase', 'Purchase')} required
        noun={t('financeHub:hub.newVendorBill.purchaseNoun', 'purchase')}
        value={purchaseId} selectedOption={options.find((o) => o.value === purchaseId) ?? null}
        loadOptions={() => Promise.resolve(options)} onChange={(v) => setPurchaseId(v || null)}
        statusOverride={purchases.isPending ? 'loading' : purchases.isError ? 'error' : undefined} onRetry={() => void purchases.refetch()}
        emptyMessage={(query) => query ? undefined : t('financeHub:hub.newVendorBill.none', 'No purchase is ready for a bill. A purchase takes a bill once it is approved or ordered.')}
        helper={t('financeHub:hub.newVendorBill.help', 'Choose the purchase this supplier bill is for. The next screen shows whether the order and receipt hold the bill.')} />
    </EntityFormModal>
  );
};

import React, { useCallback, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { useVendorOptions, type VendorOption } from '@/src/hooks/useFkOptions';
import { formatCurrency } from '@/src/lib/format';
import type { ProcurementDetail } from '@/src/lib/db/procurementLifecycle';

export interface RecordOrderDialogProps {
  procurement: ProcurementDetail;
  title: string;
  /** This viewer may name the supplier of this purchase. */
  canChooseSupplier: boolean;
  /** The supplier chosen here is already saved; only the order is left to record. */
  supplierSaved: boolean;
  loading: boolean;
  error: React.ReactNode;
  onCancel: () => void;
  /** The supplier to set before the order, or null when the purchase already has one. */
  onConfirm: (supplierId: string | null) => void;
}

/** In the list a supplier shows what tells it apart: its legal name (when it goes by a short one), code and address. */
const listOption = (vendor: VendorOption): ComboboxOption => ({
  value: vendor.value,
  label: vendor.label,
  sub: [vendor.sub, vendor.code, vendor.address].filter(Boolean).join(' · ') || undefined,
  wrapLabel: true,
});

/** The order step (#3859): the supplier first, then the order. Mount it only while the step is open. */
export const RecordOrderDialog: React.FC<RecordOrderDialogProps> = ({
  procurement: p, title, canChooseSupplier, supplierSaved, loading, error, onCancel, onConfirm,
}) => {
  const { t } = useTranslation(['common', 'procurementRecord', 'procurementCreate']);
  const pickerId = useId();
  const [pickedId, setPickedId] = useState<string | null>(null);
  const { data: vendors, isPending, isError, refetch } = useVendorOptions();
  const loadOptions = useCallback(async () => (vendors ?? []).map(listOption), [vendors]);

  const settledId = p.vendor_id ?? (supplierSaved ? pickedId : null);
  const supplierId = settledId ?? pickedId;
  const supplier = vendors?.find((vendor) => vendor.value === supplierId);
  const supplierName = (p.vendor_id ? p.vendor?.name : undefined) ?? supplier?.label ?? '';
  const choosing = !settledId && canChooseSupplier;
  const listFailed = isError && !vendors;

  return (
    <ConfirmDialog
      open
      title={title}
      confirmLabel={title}
      confirmDisabled={!supplierId}
      loading={loading}
      error={error}
      initialFocus={choosing ? () => document.getElementById(pickerId) : undefined}
      onCancel={onCancel}
      onConfirm={() => onConfirm(settledId ? null : supplierId)}
      description={(
        <div className="flex flex-col gap-3">
          <p className="text-muted-foreground">
            {[p.title, p.pr_number ?? p.code, t('procurementRecord:overview.linesCount', { count: p.items.length, defaultValue: '{{count}} lines' })].filter(Boolean).join(' · ')}
          </p>
          {settledId ? (
            <div className="flex flex-col gap-1">
              <span className="font-semibold">{t('procurementRecord:facts.supplier', 'Supplier')}</span>
              <span className="flex flex-wrap gap-x-2">
                <span>{supplierName}</span>
                {supplier?.code && <span className="text-muted-foreground">{supplier.code}</span>}
              </span>
              <span className="text-muted-foreground">{t('procurementRecord:order.hasSupplier', 'This purchase already has its supplier.')}</span>
            </div>
          ) : canChooseSupplier ? (
            <Combobox searchSurface="vendor-picker" module="procurement"
              id={pickerId}
              label={t('procurementRecord:order.supplierRequired', 'Supplier (required)')}
              noun="supplier"
              value={pickedId}
              selectedOption={supplier ? { value: supplier.value, label: supplier.label, sub: supplier.code, inlineSub: true } : null}
              onChange={(value) => setPickedId(value)}
              loadOptions={loadOptions}
              statusOverride={isPending ? 'loading' : undefined}
              disabled={loading || listFailed}
              placeholder={t('bupot.selectVendor', 'Select a supplier…')}
              inlineOnPhone
            />
          ) : null}
          {choosing && listFailed && (
            <div role="status" className="flex flex-wrap items-center gap-2">
              {t('procurementCreate:references.suppliersError', 'Suppliers could not be loaded.')}
              <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>{t('procurementRecord:order.retrySuppliers', 'Try again')}</Button>
            </div>
          )}
          {supplierId ? (
            <p>{t('procurementRecord:order.confirmBody', 'Order {{amount}} from {{supplier}}. This records the order. It does not send it to the supplier.', {
              amount: formatCurrency(Number(p.total_value), p.currency),
              supplier: supplierName,
            })}</p>
          ) : (
            <p className="text-muted-foreground">{canChooseSupplier
              ? t('procurementRecord:order.needsSupplier', 'An order needs its supplier. Choose it, then record the order.')
              : t('procurementRecord:order.cannotChooseSupplier', 'An order needs its supplier. You cannot choose it on this purchase. Ask a project manager or Finance to set it.')}</p>
          )}
        </div>
      )}
    />
  );
};

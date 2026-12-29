import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { stockUnitCode } from '@/src/lib/i18n/stockUnitLabel';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { Combobox, DateField, TextField } from '@/src/components/blocks/fields';
import { ProjectSearchField, type ProjectChoice } from '@/src/components/projects/ProjectSearchField';
import { useToast } from '@/src/components/blocks/Toast';
import { useProjectWorkOrdersForStock } from '@/src/hooks/useStockWorkOrderTransfer';
import { useReservationRefresh } from '@/src/hooks/useStockReservations';
import { stockReservationsRepository as repo } from '@/src/lib/repositories/stockReservations';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { formatQuantity, isPositiveDecimal, readQuantity } from '@/src/lib/stockFormat';
import { useStockErrorText } from './useStockErrorText';

interface Props { itemId: string; itemLabel: string; warehouseId: string; warehouseLabel: string; freeQty?: string; unitCode?: string; onClose: () => void }

const woLabel = (w: { wo_number?: string | null; title?: string | null; id: string }): string => [w.wo_number, w.title].filter(Boolean).join(' - ') || w.id;

/** Reserve a quantity of one item at one location for a work order (#2693). The database decides free quantity and who may reserve. */
export const ReservationForm: React.FC<Props> = ({ itemId, itemLabel, warehouseId, warehouseLabel, freeQty, unitCode, onClose }) => {
  const { t } = useTranslation('stock');
  const { toast } = useToast();
  const errorText = useStockErrorText();
  const refresh = useReservationRefresh();
  const requestId = useRef(crypto.randomUUID());
  const [pickedProject, setPickedProject] = useState<ProjectChoice | null>(null);
  const [projectId, setProjectId] = useState('');
  const [workOrderId, setWorkOrderId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const [saving, setSaving] = useState(false);
  const workOrders = useProjectWorkOrdersForStock(projectId || undefined);
  const wos = (workOrders.data ?? []).filter((w) => w.status === 'Draft' || w.status === 'Issued');

  const woOption = (w: { id: string; wo_number?: string | null; title?: string | null }) => ({ value: w.id, label: woLabel(w), wrapLabel: true });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const q = readQuantity(quantity);
    const next: Record<string, string> = {};
    if (!workOrderId) next.workOrder = t('reservations.form.errWorkOrder');
    if (!isPositiveDecimal(q)) next.quantity = t('reservations.form.errQuantity');
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setSaving(true);
    repo.reserve({ workOrderId, itemId, warehouseId, quantity: q, expiresOn: expiresOn || null, note }, requestId.current)
      .then(async () => { await refresh(); toast(t('reservations.form.saved'), undefined, 'success'); onClose(); })
      .catch((err: unknown) => setSubmitError({ headline: errorText(err) }))
      .finally(() => setSaving(false));
  };

  return (
    <EntityFormModal open title={t('reservations.form.title')} submitLabel={t('reservations.form.submit')} onSubmit={submit} onClose={onClose} loading={saving} dirty submitError={submitError}>
      <FormGrid>
        <p className="text-sm text-muted-foreground">{`${itemLabel} · ${warehouseLabel}`}</p>
        <ProjectSearchField id="reservation-project" label={t('reservations.form.project')} statuses={['Ongoing Project']} value={projectId} selected={pickedProject} noneLabel={t('reservations.form.projectPlaceholder')}
          onChange={(v, picked) => { setPickedProject(picked); setProjectId(v); setWorkOrderId(''); }} />
        <Combobox searchSurface="work-order-picker" module="stock" id="reservation-work-order" label={t('reservations.form.workOrder')} required value={workOrderId || null} selectedOption={wos.filter((w) => w.id === workOrderId).map(woOption)[0] ?? null}
          placeholder={t('reservations.form.workOrderPlaceholder')} noun="work order" error={errors.workOrder} disabled={!projectId}
          onChange={(v) => { setWorkOrderId(v); setErrors((e) => ({ ...e, workOrder: '' })); }} loadOptions={() => Promise.resolve(wos.map(woOption))} />
        <TextField id="reservation-quantity" label={t('reservations.form.quantity')} required inputMode="decimal" value={quantity} error={errors.quantity}
          helper={freeQty === undefined ? undefined : t('reservations.form.free', { qty: formatQuantity(freeQty, getNumberLocale()), unit: stockUnitCode(unitCode ?? '', t) })}
          onChange={(v) => { setQuantity(v); setErrors((e) => ({ ...e, quantity: '' })); }} />
        <DateField label={t('reservations.form.expires')} value={expiresOn} onChange={setExpiresOn} helper={t('reservations.form.expiresHelp')} />
        <TextField id="reservation-note" label={t('reservations.form.note')} value={note} onChange={setNote} />
      </FormGrid>
    </EntityFormModal>
  );
};

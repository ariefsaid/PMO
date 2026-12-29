import React, { useState } from 'react';
import { CompanyChoice } from '@/src/components/companies/CompanyChoice';
import { DateField } from '@/src/components/blocks/fields';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FormGrid, useEntityForm, type SubmitError } from '@/src/components/blocks/form';
import { SelectField, TextField } from '@/src/components/blocks/fields';
import { CurrencyAmountField } from '@/src/components/blocks/fields/CurrencyAmountField';
import { useGoverningCurrency, effectiveCurrency } from '@/src/hooks/useGoverningCurrency';
import { useEquipmentCurrencyText } from './currencyText';
import { useToast } from '@/src/components/blocks/Toast';
import { useCompanyOptions } from '@/src/hooks/useCompanies';
import { useCreateAsset, useCreateRentedAsset, useUpdateAsset } from '@/src/hooks/useEquipment';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { normalizeLocalizedDecimal } from '@/src/lib/format';
import type { EquipmentAssetRow } from '@/src/lib/db/equipment';

/**
 * One form for a new or an edited machine. A rented machine carries its first rental period on the same form (vendor, rate,
 * start, end) and is saved in one step; the rental history and later rate changes live on the machine's own page.
 * A new machine opens on its own page after the save (#3854), so the person sees what was saved.
 * UX only: `create_rented_equipment_asset` and the asset column grants decide who may save.
 */
export const AssetFormModal: React.FC<{ asset?: EquipmentAssetRow; onClose: () => void; onSaved?: () => void }> = ({ asset, onClose, onSaved }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const navigate = useNavigate();
  const create = useCreateAsset();
  const createRented = useCreateRentedAsset();
  const update = useUpdateAsset();
  const vendors = useCompanyOptions({ enabled: !asset }, 'Vendor');
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const currencyText = useEquipmentCurrencyText();
  const editing = Boolean(asset);
  const form = useEntityForm({
    initialValues: {
      code: asset?.code ?? '', name: asset?.name ?? '', unit: asset?.default_unit ?? 'hours',
      clientRef: asset?.client_ref ?? '', clientPass: asset?.client_pass_status ?? 'not_required',
      ownership: 'owned', vendor: '', rate: '', basis: 'day', rentedFrom: '', rentedTo: '',
    },
    idPrefix: 'equipment-asset',
    requiredFields: ['code', 'name'],
    validate: (v) => {
      const errors: Record<string, string> = {};
      if (!editing && v.ownership === 'rented') {
        if (!v.vendor) errors.vendor = t('equipment:assets.errors.vendor', 'Choose the vendor the machine is rented from.');
        if (!v.rate.trim()) errors.rate = t('equipment:assets.errors.rate', 'Enter the rental rate.');
        else if (normalizeLocalizedDecimal(v.rate, 2) === null) errors.rate = t('equipment:availability.amountInvalid', 'Enter the amount as a number with at most 2 decimals');
        if (!v.rentedFrom) errors.rentedFrom = t('equipment:assets.errors.rentedFrom', 'Enter the day the rental starts.');
        else if (v.rentedTo && v.rentedTo < v.rentedFrom) errors.rentedTo = t('equipment:assets.errors.rentedTo', 'The rental cannot end before it starts.');
      }
      return errors;
    },
  });
  const f = (key: 'code' | 'name' | 'clientRef' | 'vendor' | 'rate' | 'rentedFrom' | 'rentedTo') => form.fieldProps(key);
  const rented = !editing && form.values.ownership === 'rented';
  const governing = useGoverningCurrency({ enabled: rented });
  const currency = effectiveCurrency(governing, chosen);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    void form.handleSubmit(async (v) => {
      if (v.ownership === 'rented' && !asset && currency === null) { setSubmitError({ headline: t('equipment:availability.currencyNeeded', 'Wait for the currency, or choose one.') }); return; }
      let createdId: string | null = null;
      try {
        if (asset) {
          await update.mutateAsync({
            id: asset.id,
            patch: {
              code: v.code.trim(), name: v.name.trim(), default_unit: v.unit as 'hours' | 'days',
              // #3097: the client's own reference and the state of their site pass ride the unit's edit right.
              client_ref: v.clientRef.trim() || null,
              client_pass_status: v.clientPass as 'not_required' | 'pending' | 'approved' | 'rejected',
            },
          });
          toast(t('equipment:assets.updated', 'Equipment saved'), undefined, 'success');
        } else if (v.ownership === 'rented') {
          createdId = await createRented.mutateAsync({
            code: v.code.trim(), name: v.name.trim(), default_unit: v.unit as 'hours' | 'days', vendor_id: v.vendor,
            rate: normalizeLocalizedDecimal(v.rate, 2) ?? v.rate, basis: v.basis as 'hour' | 'day' | 'month', currency: currency as string,
            rented_from: v.rentedFrom, rented_to: v.rentedTo || null,
          });
          toast(t('equipment:assets.createdRented', 'Rented equipment added'), undefined, 'success');
        } else {
          createdId = (await create.mutateAsync({ code: v.code.trim(), name: v.name.trim(), default_unit: v.unit as 'hours' | 'days' })).id;
          toast(t('equipment:assets.created', 'Asset created'), undefined, 'success');
        }
        onSaved?.();
        onClose();
        if (createdId) navigate(`/equipment/assets/${createdId}`);
      } catch (err) {
        const c = classifyMutationError(err);
        setSubmitError({ headline: c.headline, detail: c.detail });
      }
    });
  };
  return (
    <EntityFormModal open title={editing ? t('equipment:assets.editTitle', 'Edit equipment') : t('equipment:assets.newTitle', 'New equipment asset')}
      submitLabel={editing ? t('equipment:assets.save', 'Save') : t('equipment:assets.create', 'Create asset')} onSubmit={submit} onClose={onClose}
      loading={form.isSubmitting} dirty={form.isDirty} submitDisabled={!form.isComplete || (rented && currency === null)} submitError={submitError}>
      <FormGrid>
        <TextField label={t('equipment:assets.code', 'Code')} required code {...f('code')} />
        <TextField label={t('equipment:assets.name', 'Name')} required {...f('name')} />
        <SelectField label={t('equipment:assets.unit', 'Default unit')} value={form.values.unit} onChange={(v) => form.setValue('unit', v)}
          options={[{ value: 'hours', label: t('equipment:unit.hours', 'hours') }, { value: 'days', label: t('equipment:unit.days', 'days') }]} />
        {editing && <>
          <TextField label={t('equipment:assets.clientRef', 'Client reference')} {...f('clientRef')} />
          <SelectField label={t('equipment:assets.clientPass', 'Client pass')} value={form.values.clientPass} onChange={(v) => form.setValue('clientPass', v)}
            options={[
              { value: 'not_required', label: t('equipment:assets.pass.not_required', 'Not required') },
              { value: 'pending', label: t('equipment:assets.pass.pending', 'Pending') },
              { value: 'approved', label: t('equipment:assets.pass.approved', 'Approved') },
              { value: 'rejected', label: t('equipment:assets.pass.rejected', 'Rejected') },
            ]} />
        </>}
        {!editing && <SelectField label={t('equipment:assets.ownership', 'Owned or rented')} value={form.values.ownership} onChange={(v) => form.setValue('ownership', v)}
          options={[{ value: 'owned', label: t('equipment:assets.owned', 'Owned') }, { value: 'rented', label: t('equipment:assets.rented', 'Rented') }]} />}
        {rented && <>
          <CompanyChoice label={t('equipment:availability.vendor', 'Vendor')} required value={form.values.vendor} error={f('vendor').error} onChange={(v) => form.setValue('vendor', v)}
            companies={vendors.data ?? []} noun="vendor" placeholder={t('equipment:availability.choose', 'Choose…')}
            status={vendors.isPending ? 'loading' : vendors.isError ? 'error' : undefined} onRetry={() => void vendors.refetch()} />
          <CurrencyAmountField required label={t('equipment:availability.rate', 'Rate')} governing={governing} chosen={chosen} onChoose={setChosen} text={currencyText} {...f('rate')} />
          <SelectField label={t('equipment:availability.basis', 'Rate basis')} value={form.values.basis} onChange={(v) => form.setValue('basis', v)}
            options={[{ value: 'hour', label: t('equipment:availability.hour', 'Hour') }, { value: 'day', label: t('equipment:assets.perDay', 'Per day') }, { value: 'month', label: t('equipment:assets.perMonth', 'Per month') }]} />
          <DateField label={t('equipment:availability.rentedFrom', 'Rental start')} required {...f('rentedFrom')} />
          <DateField label={t('equipment:availability.rentedTo', 'Rental end (optional)')} {...f('rentedTo')} />
        </>}
      </FormGrid>
      {editing && asset && <p className="mt-3 text-sm text-muted-foreground">
        {t('equipment:assets.termsElsewhere', 'Rental periods and rate changes are on the equipment\'s own page.')}{' '}
        <Link className="text-primary-text underline" to={`/equipment/assets/${asset.id}`}>{t('equipment:assets.openRecord', 'Open the equipment page')}</Link>
      </p>}
    </EntityFormModal>
  );
};

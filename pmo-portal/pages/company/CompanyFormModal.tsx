import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { companyIdentityChanged } from '@/src/lib/crmOwnership';
import React, { useEffect, useMemo, useState } from 'react';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FormSection, FormGrid, useEntityForm, type SubmitError } from '@/src/components/blocks/form';
import { TextField, SelectField } from '@/src/components/blocks/fields';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { useStaleSaveError } from '@/src/components/blocks/form/staleSave';
import { typeLabels } from './companyTypeLabels';
import type { CompanyListRow, CompanyType, CompanyInput } from '@/src/lib/db/companies';
import { TaskPushBadge } from '@/src/components/tasks/TaskPushBadge';
import { IDLE_PENDING_PUSH, type PendingPushState } from '@/src/lib/adapterSeam/pendingPush';
import { safeTrack, trackJobStarted, trackJobDone } from '@/src/lib/analytics';

/**
 * The ONE company create/edit form (PGA02-003 / OE01-005): the directory's former
 * CompanyFormModal, now also the record page's edit modal. Field mapping, normalization,
 * external-ownership gating, identity-changed guard, pending-push badge and persistent
 * submit-error handling live here so a company-field or edit-rule change can never be
 * reconciled across two forms (or missed on one surface).
 */

interface FormValues {
  name: string;
  short_name: string;
  type: CompanyType;
  clientNumberSegment: string;
  /** #3025: PMO-native vendor master data — code, address, payment terms. */
  vendorCode: string;
  address: string;
  paymentTermsDays: string;
  /** #3025 slice 2: the vendor's tax number (its own side table; edit paths only). */
  taxNumber: string;
}

/**
 * `t` has to be threaded in: the message is user-visible, and a module-level literal cannot reach
 * the active locale. The validation SHAPE is unchanged — same fields, same trigger, same keys.
 */
const makeValidate =
  (t: TFunction) =>
  (v: FormValues): Partial<Record<keyof FormValues, string>> => {
    const errors: Partial<Record<keyof FormValues, string>> = {};
    if (!v.name.trim())
      errors.name = t('companies.form.errors.nameRequired', 'Company name is required.');
    if (!paymentTermsValid(v.paymentTermsDays))
      errors.paymentTermsDays = t(
        'companies.form.paymentTermsDays.errors.daysRequired',
        'Payment terms are a whole number of days, or empty.',
      );
    return errors;
  };

function ownershipReadyForForm(mode: CompanyFormModalProps['ownership']) { return mode === 'pmo' || mode === 'external'; }

/** A whole number of days in 0..365 (the 2800 bound), or empty to clear. #3025. */
const paymentTermsValid = (v: string) => v.trim() === '' || (/^\d+$/.test(v.trim()) && Number(v.trim()) <= 365);

/**
 * Outcome of the caller's edit save. PGA02-001: the record save and the client-number segment
 * save are two sequential mutations — when the SEGMENT fails after the company row committed,
 * the caller reports `segmentSaveError` and this form states the PARTIAL truth in-dialog
 * (persistent, AC-ERR-001) instead of reporting the whole save as failed.
 */
export interface CompanySaveOutcome {
  segmentSaveError?: unknown;
}

export interface CompanyFormModalProps {
  /** Null = create mode. */
  /** The row may come from the server-paged directory (#1989) or a full record read — the form reads only the directory projection. */
  company: CompanyListRow | null;
  ownership: 'pmo' | 'external' | 'unknown' | 'error';
  /** ADR-0056/FR-EAS-060..063 pending-push state for a flipped org's Vendor/Client write (directory only). */
  pendingPush?: PendingPushState;
  onClose: () => void;
  onCreate?: (input: CompanyInput) => Promise<void>;
  /** `opened` is the row as the form opened it: the save writes only what changed since, and refuses an older copy (#3797). */
  onUpdate: (id: string, input: CompanyInput, segment: string | null, opened?: CompanyListRow) => Promise<CompanySaveOutcome | void>;
  /** #3025 slice 2: present only where the caller can save the vendor's tax number (edit paths
   *  with repository access); the sensitive value rides its own side table, so it is a follow-up
   *  write after the company row, reported as a partial save when it fails.
   *  `undefined` means unknown (not loaded, or the read failed): the form then neither shows nor
   *  writes it, because unknown is not empty and writing it would delete the stored number. */
  taxNumber?: string | null;
  onTaxNumberUpdate?: (companyId: string, taxNumber: string | null) => Promise<void>;
  onError: (err: unknown) => void;
}

export const CompanyFormModal: React.FC<CompanyFormModalProps> = ({
  company,
  ownership,
  pendingPush = IDLE_PENDING_PUSH,
  onClose,
  onCreate,
  onUpdate,
  taxNumber,
  onTaxNumberUpdate,
  onError,
}) => {
  const { t } = useTranslation();
  const isEdit = !!company;
  const nativeReadOnly = !ownershipReadyForForm(ownership) || (isEdit && company.type !== 'Internal' && ownership === 'external');
  // Identity changes only when `t` does (i.e. on a language change), so `useEntityForm`'s
  // `runValidate` memo behaves exactly as it did with the old module-level function.
  const validate = useMemo(() => makeValidate(t), [t]);
  const typeOptions = useMemo(() => {
    const labels = typeLabels(t);
    return [
      { value: 'Client', label: labels.Client },
      { value: 'Vendor', label: labels.Vendor },
      ...(!isEdit && ownership === 'external' ? [] : [{ value: 'Internal', label: labels.Internal }]),
    ];
  }, [t, isEdit, ownership]);
  const form = useEntityForm<FormValues>({
    initialValues: {
      name: company?.name ?? '',
      short_name: company?.short_name ?? '',
      type: company?.type ?? 'Client',
      clientNumberSegment: company?.client_number_segment ?? '',
      vendorCode: company?.vendor_code ?? '',
      address: company?.address ?? '',
      paymentTermsDays: company?.payment_terms_days == null ? '' : String(company.payment_terms_days),
      taxNumber: taxNumber ?? '',
    },
    validate,
    idPrefix: 'company-form',
    // F8 (AC-IXD-FORM-F8): submit stays disabled until the required name is present.
    requiredFields: ['name'],
    module: 'companies',
  });

  const nameField = form.fieldProps('name');
  const shortNameField = form.fieldProps('short_name');
  const typeField = form.fieldProps('type');
  const clientNumberSegmentField = form.fieldProps('clientNumberSegment');
  const vendorCodeField = form.fieldProps('vendorCode');
  const addressField = form.fieldProps('address');
  const paymentTermsDaysField = form.fieldProps('paymentTermsDays');
  const taxNumberField = form.fieldProps('taxNumber');
  // What the dialog knew when it opened (a later load does not reach the seeded field), and the
  // value last stored: the tax number is written only when the user changed it from that.
  const [taxNumberAtOpen] = useState(taxNumber);
  const [opened] = useState(() => company);
  const staleSaveError = useStaleSaveError(onClose);
  const taxNumberStored = React.useRef(taxNumberAtOpen ?? '');
  const taxNumberEditable = !!onTaxNumberUpdate && taxNumberAtOpen !== undefined;

  // AC-ERR-001: a rejected save gets PERSISTENT in-dialog evidence, not only the corner
  // toast (which auto-dismisses, leaving the modal indistinguishable from a pristine form
  // with data in it). `suppressCapture` because the page's `onError` classifies the same
  // rejection for the toast and owns the single `save_failed` event.
  // PUR-7 start: the company form mounts open.
  useEffect(() => { safeTrack(() => trackJobStarted('PUR-7')); }, []);
  const [saveError, setSaveError] = useState<SubmitError | null>(null);
  // PGA02-001: a PARTIAL save (company row committed, segment write failed) gets its own
  // persistent warning — distinct from the total-failure block, which would wrongly claim
  // "Nothing was saved".
  const [partialSave, setPartialSave] = useState<SubmitError | null>(null);

  const errorSummary = form.errors.name
    ? [{ fieldId: nameField.id, message: form.errors.name }]
    : undefined;
  const identityChanged = ownership === 'external' && company !== null && companyIdentityChanged(form.values, company);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void form.handleSubmit(async (values) => {
      if (!ownershipReadyForForm(ownership) || (!isEdit && ownership === 'external' && values.type === 'Internal')
        || (ownership === 'external' && company && companyIdentityChanged(values, company))) return;
      const input: CompanyInput = {
        name: nativeReadOnly && company ? company.name : values.name.trim(),
        type: values.type,
        ...(nativeReadOnly || values.short_name.trim() || company?.short_name
          ? { short_name: values.short_name.trim() || null }
          : {}),
        // #3025: the vendor master data travels whenever the form could have shown it — present
        // on a vendor edit (so clearing works), only the filled fields on a create, and omitted
        // otherwise so a client edit never writes it.
        ...(values.type === 'Vendor'
          ? Object.fromEntries(Object.entries({
            vendor_code: values.vendorCode.trim() || null,
            address: values.address.trim() || null,
            payment_terms_days: values.paymentTermsDays.trim() === '' ? null : Number(values.paymentTermsDays.trim()),
          }).filter(([, v]) => isEdit || v !== null))
          : {}),
      };
      try {
        if (isEdit && company) {
          const outcome = await onUpdate(company.id, input, values.clientNumberSegment.trim() || null, opened ?? undefined);
          // PGA02-001: the company row committed but the follow-up segment write failed. State the
          // partial truth in a persistent in-dialog notice and keep the modal open for a segment
          // retry — the name/type change is NOT rolled back by closing (or by a generic
          // "nothing was saved" error that misstates what already happened).
          if (outcome && 'segmentSaveError' in outcome && outcome.segmentSaveError) {
            const { detail } = classifyMutationError(outcome.segmentSaveError, undefined, {
              module: 'companies',
              operation: 'update',
              suppressCapture: true,
            });
            setPartialSave({
              headline: t('companies.form.partialSave.headline', 'Company saved, but one change did not persist'),
              detail: `${t('companies.form.partialSave.segmentDetail', 'The client-number segment could not be saved. Review it and save again.')} ${detail}`,
            });
            onError(outcome.segmentSaveError);
            return;
          }
        } else if (onCreate) {
          await onCreate(input);
        } else {
          return;
        }
        // #3025 slice 2: the tax number rides its own side table — a follow-up write where the
        // caller gave the form the means (edit paths with repository access). A failure is a
        // partial save, exactly like the segment: the company row committed, the tax number did
        // not, and the dialog must say so instead of claiming nothing was saved.
        const nextTaxNumber = values.taxNumber.trim();
        if (isEdit && company && onTaxNumberUpdate && taxNumberEditable && values.type === 'Vendor'
            && nextTaxNumber !== taxNumberStored.current) {
          try {
            await onTaxNumberUpdate(company.id, nextTaxNumber || null);
            taxNumberStored.current = nextTaxNumber;
          } catch (taxErr) {
            const { detail } = classifyMutationError(taxErr, undefined, {
              module: 'companies',
              operation: 'update',
              suppressCapture: true,
            });
            setPartialSave({
              headline: t('companies.form.partialSave.headline', 'Company saved, but one change did not persist'),
              detail: `${t('companies.form.partialSave.taxDetail', 'The tax number could not be saved. Review it and save again.')} ${detail}`,
            });
            onError(taxErr);
            return;
          }
        }
        setPartialSave(null);
        setSaveError(null);
        safeTrack(() => trackJobDone('PUR-7'));
      } catch (err) {
        const { headline, detail } = classifyMutationError(err, undefined, {
          module: 'companies',
          operation: isEdit ? 'update' : 'create',
          suppressCapture: true,
        });
        setSaveError(staleSaveError(err, { headline, detail }));
        onError(err);
      }
    });
  };

  return (
    <EntityFormModal
      open
      title={
        isEdit
          ? t('companies.form.editTitle', 'Edit company')
          : t('companies.form.newTitle', 'New company')
      }
      submitLabel={
        isEdit
          ? t('companies.form.editSubmit', 'Save company')
          : t('companies.form.newSubmit', 'Create company')
      }
      onSubmit={handleSubmit}
      onClose={onClose}
      loading={form.isSubmitting}
      dirty={form.isDirty}
      submitDisabled={!form.isComplete || !ownershipReadyForForm(ownership) || identityChanged || (!isEdit && ownership === 'external' && form.values.type === 'Internal')}
      errorSummary={errorSummary}
      submitError={saveError}
    >
      {identityChanged && <p className="mb-3 text-sm text-muted-foreground">{t('crm:ownershipChanged', 'Ownership changed while you were editing. Close and reopen the form to continue.')}</p>}
      {partialSave && (
        <StatusNotice tone="warning" density="roomy" flow data-testid="company-partial-save" role="alert" aria-label={partialSave.headline} className="mb-4">
          <div className="min-w-0">
            <div className="text-control font-semibold">{partialSave.headline}</div>
            <p className="text-control text-muted-foreground">{partialSave.detail}</p>
          </div>
        </StatusNotice>
      )}
      {pendingPush.status !== 'idle' && (
        <div className="mb-3.5 flex justify-end">
          <TaskPushBadge state={pendingPush} />
        </div>
      )}
      <FormSection legend={t('companies.form.sections.identity', 'Identity')}>
        <FormGrid>
          <TextField
            disabled={nativeReadOnly}
            id={nameField.id}
            label={t('companies.form.name.label', 'Company name')}
            required
            value={nameField.value}
            onChange={nameField.onChange}
            onBlur={nameField.onBlur}
            error={nameField.error}
            placeholder={t('companies.form.name.placeholder', 'e.g. Cascade Port Authority')}
            autoComplete="organization"
            fullWidth
          />
          <TextField
            id={shortNameField.id}
            label={t('companies.form.shortName.label', 'Short name')}
            helper={t('companies.form.shortName.hint', 'Optional display name used across PMO. The legal name stays unchanged.')}
            value={shortNameField.value}
            onChange={shortNameField.onChange}
            onBlur={shortNameField.onBlur}
            fullWidth
          />
          <SelectField
            disabled={nativeReadOnly || (isEdit && ownership === 'external')}
            id={typeField.id}
            label={t('companies.form.type.label', 'Type')}
            required
            value={typeField.value}
            onChange={(v) => typeField.onChange(v as CompanyType)}
            onBlur={typeField.onBlur}
            options={typeOptions}
          />
          {!isEdit && ownership === 'external' && form.values.type === 'Internal' && <p className="text-sm text-muted-foreground">{t('crm:chooseParty', 'Choose a client or supplier to continue.')}</p>}
          {isEdit && (
            <TextField
              id={clientNumberSegmentField.id}
              label={t('companies.form.clientNumberSegment.label', 'Client number segment')}
              value={clientNumberSegmentField.value}
              onChange={clientNumberSegmentField.onChange}
              onBlur={clientNumberSegmentField.onBlur}
              placeholder={t('companies.form.clientNumberSegment.placeholder', 'e.g. RIS')}
              code
            />
          )}
        </FormGrid>
      </FormSection>
      {form.values.type === 'Vendor' && (
        <FormSection legend={t('companies.form.sections.vendorDetails', 'Vendor details')}>
          <FormGrid>
            <TextField
              id={vendorCodeField.id}
              label={t('companies.form.vendorCode.label', 'Vendor code')}
              helper={t('companies.form.vendorCode.hint', "The buyer's own code for this vendor, kept in PMO.")}
              value={vendorCodeField.value}
              onChange={vendorCodeField.onChange}
              onBlur={vendorCodeField.onBlur}
            />
            <TextField
              id={paymentTermsDaysField.id}
              label={t('companies.form.paymentTermsDays.label', 'Payment terms (days)')}
              helper={t('companies.form.paymentTermsDays.hint', 'Agreed payment terms in days, e.g. 30.')}
              value={paymentTermsDaysField.value}
              onChange={paymentTermsDaysField.onChange}
              onBlur={paymentTermsDaysField.onBlur}
              error={paymentTermsDaysField.error}
              inputMode="numeric"
            />
            {taxNumberEditable && (
              <TextField
                id={taxNumberField.id}
                label={t('companies.form.taxNumber.label', 'Tax number')}
                helper={t('companies.form.taxNumber.hint', "The vendor's registered tax number (NPWP); readable only by vendor-edit roles.")}
                value={taxNumberField.value}
                onChange={taxNumberField.onChange}
                onBlur={taxNumberField.onBlur}
              />
            )}
            <TextField
              id={addressField.id}
              label={t('companies.form.address.label', 'Address')}
              value={addressField.value}
              onChange={addressField.onChange}
              onBlur={addressField.onBlur}
              fullWidth
            />
          </FormGrid>
        </FormSection>
      )}
    </EntityFormModal>
  );
};

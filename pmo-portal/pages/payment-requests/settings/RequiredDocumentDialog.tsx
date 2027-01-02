import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FieldError } from '@/src/components/blocks/form';
import { SelectField, TextArea, TextField } from '@/src/components/blocks/fields';
import { NumberField } from '@/src/components/blocks/fields/NumberField';
import { Switch } from '@/src/components/blocks/Switch';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { usePaymentRequestMutations } from '@/src/hooks/useProcurementRecords';
import { formatMoneyInputValue, parseMoneyInput } from '@/src/lib/format';
import { TEXT_LIMITS, type PaymentRequestDocKind, type PaymentRequestSettings } from '@/src/lib/paymentRequests/contract';
import { useRefusalText } from '@/src/lib/refusals';

interface RequiredDocumentDialogProps {
  /** Null adds a document. */
  document: PaymentRequestSettings['required_documents'][number] | null;
  nextSort: (kind: PaymentRequestDocKind) => number;
  currency: string;
  onClose: () => void;
}

/** Adds or changes one required document. It saves that document at once, apart from the save of the page. */
export const RequiredDocumentDialog: React.FC<RequiredDocumentDialogProps> = ({ document, nextSort, currency, onClose }) => {
  const { t } = useTranslation(['paymentRequestsSettings', 'paymentRequests']);
  const refusalOf = useRefusalText();
  const { saveRequiredDocument } = usePaymentRequestMutations();
  const first = { kind: document?.kind ?? ('' as PaymentRequestDocKind | ''), name: document?.name ?? '', from: document?.min_amount == null ? '' : formatMoneyInputValue(Number(document.min_amount)), note: document?.note ?? '', tax: document?.tax_document ?? false };
  const [values, setValues] = useState(first);
  const [error, setError] = useState<string | null>(null);
  const set = (next: Partial<typeof first>) => { setError(null); setValues((v) => ({ ...v, ...next })); };
  const amount = values.from.trim() === '' ? null : parseMoneyInput(values.from);
  const amountInvalid = values.from.trim() !== '' && (amount === null || amount < 0);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!values.kind || amountInvalid) return;
    try {
      await saveRequiredDocument.mutateAsync({ id: document?.id, kind: values.kind, name: values.name.trim(), minAmount: amount, note: values.note.trim(), taxDocument: values.tax, sort: document && document.kind === values.kind ? document.sort : nextSort(values.kind) });
      onClose();
    } catch (err) { const { headline, detail } = refusalOf(err); setError(detail || headline); }
  };
  return (
    <EntityFormModal open title={document ? t('dialog.editTitle', 'Edit the required document') : t('documents.add', 'Add a required document')} submitLabel={t('dialog.save', 'Save')} cancelLabel={t('paymentRequests:form.cancel', 'Cancel')}
      onSubmit={(e) => void submit(e)} onClose={onClose} loading={saveRequiredDocument.isPending} dirty={JSON.stringify(values) !== JSON.stringify(first)} submitDisabled={!values.kind || !values.name.trim() || amountInvalid}>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField fullWidth label={t('paymentRequests:form.kind', 'Type')} required value={values.kind} onChange={(kind) => set({ kind: kind as PaymentRequestDocKind })} placeholder={t('paymentRequests:form.choose', 'Choose')}
          options={[{ value: 'goods', label: t('paymentRequests:docKind.goods', 'Goods') }, { value: 'service', label: t('paymentRequests:docKind.service', 'Service') }, { value: 'rental', label: t('paymentRequests:docKind.rental', 'Rental') }]} />
        <TextField fullWidth label={t('dialog.name', 'Document name')} required value={values.name} onChange={(name) => set({ name })} maxLength={TEXT_LIMITS.documentName} />
        <NumberField fullWidth localeAware prefix={currency} label={t('dialog.from', 'Required from amount (optional)')} value={values.from} onChange={(from) => set({ from })} error={amountInvalid ? t('dialog.fromInvalid', 'Type an amount of zero or more.') : undefined} />
        <div className="sm:col-span-2"><TextArea fullWidth label={t('dialog.note', 'Note for the requester (optional)')} value={values.note} onChange={(note) => set({ note })} rows={2} maxLength={TEXT_LIMITS.documentNote} /></div>
      </div>
      <div className="mt-4 flex items-start gap-2.5 border-t border-border pt-3">
        <Switch checked={values.tax} onChange={(tax) => set({ tax })} label={t('documents.taxDocument', 'Tax document')} describedBy="required-document-tax-help" />
        <span className="shrink-0 text-control font-medium">{t('documents.taxDocument', 'Tax document')}</span>
        <span id="required-document-tax-help" className="text-control text-muted-foreground">{t('dialog.taxHelp', 'The tax checker reads this file. When it is replaced, the tax check repeats.')}</span>
      </div>
      {error && <FieldError>{error}</FieldError>}
    </EntityFormModal>
  );
};

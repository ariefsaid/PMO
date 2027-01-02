import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { FieldRow, FieldRowActions } from '@/src/components/blocks/fields/FieldRow';
import { TextField } from '@/src/components/blocks/fields/TextField';
import { Button as LinkButton } from '@/src/components/shadcn/button';
import { useAccountingReferenceMutations } from '@/src/hooks/useProcurementRecords';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { TEXT_LIMITS, type AccountingReferenceEntity } from '@/src/lib/paymentRequests/contract';

export interface ReferenceFieldProps {
  entity: AccountingReferenceEntity;
  entityId: string;
  reference: string | null;
  canEdit: boolean;
}

/** The accounting reference of one request, bill or payment (`useAccountingReferenceMutations`). Host: `PaymentRequestPage`. */
export const ReferenceField: React.FC<ReferenceFieldProps> = ({ entity, entityId, reference, canEdit }) => {
  const { t } = useTranslation('paymentRequestsImport');
  const { set } = useAccountingReferenceMutations();
  const [draft, setDraft] = useState<string | null>(null);
  const label = t('paymentRequestsImport:field.label', 'Accounting reference');
  const max = TEXT_LIMITS.reference;

  if (canEdit && draft !== null) {
    const text = draft.trim();
    const tooLong = text.length > max;
    const ready = text !== '' && !tooLong && text !== reference;
    const close = () => { setDraft(null); set.reset(); };
    const save = () => { if (ready && !set.isPending) set.mutate({ entity, entityId, reference: text }, { onSuccess: close }); };
    const failed = set.error ? classifyMutationError(set.error) : null;
    return (
      <FieldRow className="max-w-[34rem]" onKeyDown={(event) => {
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) { event.preventDefault(); save(); }
        if (event.key === 'Escape' && !set.isPending) { event.stopPropagation(); close(); }
      }}>
        <TextField
          label={label} value={draft} onChange={setDraft} code autoFocus wrapperClassName="min-w-0 flex-1 basis-60"
          helper={t('paymentRequestsImport:field.help', 'Up to {{max}} characters. From your books.', { max })}
          error={tooLong ? t('paymentRequestsImport:reference.tooLong', 'The reference is too long. Use up to {{max}} characters.', { max }) : failed ? [failed.headline, failed.detail].filter(Boolean).join(' ') : undefined}
        />
        <FieldRowActions>
          <Button variant="primary" className="touch-target" disabled={!ready} loading={set.isPending} onClick={save}>{t('paymentRequestsImport:field.save', 'Save')}</Button>
          <Button variant="ghost" className="touch-target" disabled={set.isPending} onClick={close}>{t('paymentRequestsImport:field.cancel', 'Cancel')}</Button>
        </FieldRowActions>
      </FieldRow>
    );
  }
  return (
    <div className="min-w-0 text-control">
      <div className="text-muted-foreground">{label}</div>
      <div className="flex min-h-6 flex-wrap items-center gap-2">
        {reference
          ? <span className="min-w-0 break-words font-semibold text-foreground">{reference}</span>
          : <span className="text-muted-foreground">{t('paymentRequestsImport:field.none', 'None yet')}</span>}
        {canEdit && (
          <LinkButton variant="link" className="h-auto p-0 text-primary-text max-sm:min-h-11" onClick={() => setDraft(reference ?? '')}>
            {reference ? <><Icon name="pencil" className="size-4" />{t('paymentRequestsImport:field.change', 'Change')}</> : t('paymentRequestsImport:field.add', 'Add a reference')}
          </LinkButton>
        )}
      </div>
    </div>
  );
};

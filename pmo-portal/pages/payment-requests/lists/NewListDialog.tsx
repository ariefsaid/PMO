import { FormDialog } from '@/src/components/blocks/dialogs/FormDialog';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { DateField } from '@/src/components/blocks/fields/DateField';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { usePaymentListMutations } from '@/src/hooks/useProcurementRecords';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { formatDay } from '@/src/lib/format';
import { ISO_DAY } from '@/src/lib/parseDayInput';
import { refusalLine, useRefusalText } from '@/src/lib/refusals';

/** A new list needs one thing: the date on which its bills are paid. The date is also its name. */
export const NewListDialog: React.FC<{ onClose: () => void; onCreated: (list: { id: string; title: string }) => void | Promise<void> }> = ({ onClose, onCreated }) => {
  const { t } = useTranslation('paymentLists');
  const refused = useRefusalText();
  const { create } = usePaymentListMutations();
  const [date, setDate] = useState(useOrgToday());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true); setError(null);
    const title = formatDay(date);
    try {
      const id = await create.mutateAsync({ title, plannedDate: date });
      await onCreated({ id, title });
    } catch (err) { setError(refusalLine(refused(err))); setBusy(false); }
  };
  return (
    <FormDialog title={t('newList')} onClose={onClose} busy={busy} footer={<>
      <Button variant="ghost" onClick={onClose} disabled={busy}>{t('cancel')}</Button>
      <Button onClick={() => void submit()} loading={busy} disabled={!ISO_DAY.test(date)}>{t('create.submit')}</Button>
    </>}>
      <DateField id="payment-list-date" label={t('create.date')} required value={date} onChange={setDate} />
      {error && <StatusNotice tone="error" density="inset" foreground role="alert" icon={<Icon name="alert" aria-hidden className="text-destructive" />} title={t('create.failed')}><p>{error}</p></StatusNotice>}
    </FormDialog>
  );
};

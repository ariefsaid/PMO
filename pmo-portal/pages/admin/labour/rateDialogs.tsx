import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import type { SubmitError } from '@/src/components/blocks/form';
import { DateField } from '@/src/components/blocks/fields';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';

/** The last day of a rate. `min` is the first day the rate may end on. The caller answers a refusal as the error to show. */
export const EndRateDialog: React.FC<{ min: string; pending: boolean; onClose: () => void; onEnd: (day: string) => Promise<SubmitError | void> | void }> = ({ min, pending, onClose, onEnd }) => {
  const { t } = useTranslation('administration');
  const [day, setDay] = useState('');
  const [error, setError] = useState<SubmitError | null>(null);
  return <EntityFormModal open title={t('labourCost.endTitle', 'End this rate')} submitLabel={t('labourCost.end', 'End')}
    submitDisabled={!day || pending} appValidates loading={pending} dirty={false} submitError={error} onClose={onClose}
    onSubmit={(e) => { e.preventDefault(); if (!day) return;
      if (day < min) { focusFirstInvalid(); return; } // the date field says so; nothing is sent
      setError(null);
      void Promise.resolve(onEnd(day)).then((refused) => { if (refused) setError(refused); }); }}>
    <DateField label={t('labourCost.lastDay', 'Last day of this rate')} required value={day} min={min} onChange={setDay} fullWidth />
  </EntityFormModal>;
};

export const ArchiveRateDialog: React.FC<{ pending: boolean; error?: string; onClose: () => void; onArchive: () => void }> = ({ pending, error, onClose, onArchive }) => {
  const { t } = useTranslation('administration');
  return <ConfirmDialog open tone="default" title={t('labourCost.archiveTitle', 'Archive this rate?')}
    description={t('labourCost.archiveDescription', 'It stops applying. A rate that already priced approved hours cannot be archived: end it instead.')}
    confirmLabel={t('labourCost.archiveRate', 'Archive rate')} loading={pending} error={error} onConfirm={onArchive} onCancel={onClose} />;
};

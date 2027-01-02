import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CanWrite } from '@/src/auth/usePermission';
import { Button } from '@/src/components/blocks/ActionButton';
import { ImportWizard } from '@/src/components/import';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { useAccountingReferenceMutations } from '@/src/hooks/useProcurementRecords';
import { makePaymentReferenceImportDescriptor } from '@/src/lib/import/paymentReferenceDescriptor';

function ReferenceWizard({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('paymentRequestsImport');
  const { importPreview: { mutateAsync: importPreview }, importSave: { mutateAsync: importSave } } = useAccountingReferenceMutations();
  const descriptor = useMemo(() => makePaymentReferenceImportDescriptor({ importPreview, importSave }, t), [importPreview, importSave, t]);
  return <ImportWizard descriptor={descriptor} onClose={onClose} />;
}

/** The import of accounting references. Host: the header of `PaymentRequestList`. */
export const ReferenceImport: React.FC = () => {
  const { t } = useTranslation('paymentRequestsImport');
  const [open, setOpen] = useState(false);
  const on = useOrgSwitch('paymentRequests').data === true;
  if (!on) return null;
  return (
    // The same people who record a payment import its reference (Finance and Admin). The database function refuses everyone else.
    <CanWrite action="pay" entity="paymentList">
      <Button variant="outline" onClick={() => setOpen(true)}>{t('paymentRequestsImport:reference.button', 'Import references')}</Button>
      {open && <ReferenceWizard onClose={() => setOpen(false)} />}
    </CanWrite>
  );
};

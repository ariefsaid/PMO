import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { CanWrite } from '@/src/auth/usePermission';
import { RateImport } from './RateImport';

/**
 * "Import rates" on Administration, Labour cost: the cost rate of each person from one spreadsheet. Shown to whoever may
 * change labour cost (Admin and Finance). This is for clarity only: the database function refuses everyone else.
 * The page draws the window outside its header. The header is drawn again when a phone is turned, and the chosen file must stay.
 */
export function useRateImport() {
  const { t } = useTranslation('labourCost');
  const [open, setOpen] = useState(false);
  return {
    importButton: <CanWrite action="manage" entity="labourCost">
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Icon name="upload" />
        {t('labourCost:import.button', 'Import rates')}
      </Button>
    </CanWrite>,
    importWindow: open && <RateImport onClose={() => setOpen(false)} />,
  };
}

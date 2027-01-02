import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ImportWizard } from '@/src/components/import';
import { CanWrite } from '@/src/auth/usePermission';
import { refreshAfterLabourCost } from '@/src/hooks/useLabourCost';
import { useOrgCurrencyState } from '@/src/hooks/useOrgCurrency';
import { useOrgId } from '@/src/hooks/useOrgId';
import { useRoleLabels } from '@/src/hooks/useRoleLabels';
import { makeLabourRateImportDescriptor } from '@/src/lib/import/labourRateDescriptor';

/** The import window of the labour rates. */
function RateImport({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('labourCost');
  const queryClient = useQueryClient();
  const orgId = useOrgId();
  const { currency, isResolved } = useOrgCurrencyState();
  const { options: roles } = useRoleLabels();
  // Until the organisation's currency is known, an amount shows without one, never with a guessed one.
  const descriptor = useMemo(
    () => makeLabourRateImportDescriptor(isResolved ? currency : '', t, (key) => roles.find((role) => role.value === key)?.label ?? key),
    [isResolved, currency, t, roles],
  );
  const close = (saved: boolean) => {
    onClose();
    if (saved) void refreshAfterLabourCost(queryClient, orgId);
  };
  return <ImportWizard descriptor={descriptor} onClose={close} />;
}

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

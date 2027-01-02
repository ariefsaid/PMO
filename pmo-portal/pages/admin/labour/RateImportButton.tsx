import React, { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ImportWizard } from '@/src/components/import';
import { CanWrite } from '@/src/auth/usePermission';
import { useOrgCurrencyState } from '@/src/hooks/useOrgCurrency';
import { useOrgId } from '@/src/hooks/useOrgId';
import { useRoleLabels } from '@/src/hooks/useRoleLabels';
import { makeLabourRateImportDescriptor } from '@/src/lib/import/labourRateDescriptor';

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
    if (!saved) return;
    void queryClient.invalidateQueries({ queryKey: ['labour-cost', orgId] });
    void queryClient.invalidateQueries({ queryKey: ['work-order-plan-vs-actual', orgId] });
  };
  return <ImportWizard descriptor={descriptor} onClose={close} />;
}

/**
 * "Import rates" on Administration, Labour cost: the cost rate of each person from one spreadsheet. Shown to whoever may
 * change labour cost (Admin and Finance). This is for clarity only: the database function refuses everyone else.
 */
export function RateImportButton() {
  const { t } = useTranslation('labourCost');
  const [open, setOpen] = useState(false);
  return (
    <CanWrite action="manage" entity="labourCost">
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Icon name="upload" />
        {/* On a phone the icon leaves the page title its room; the name stays for a screen reader. */}
        <span className="max-sm:sr-only">{t('labourCost:import.button', 'Import rates')}</span>
      </Button>
      {open && <RateImport onClose={() => setOpen(false)} />}
    </CanWrite>
  );
}

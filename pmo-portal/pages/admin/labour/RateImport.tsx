import { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ImportWizard } from '@/src/components/import';
import { useOrgCurrencyState } from '@/src/hooks/useOrgCurrency';
import { refreshAfterLabourCost } from '@/src/hooks/useLabourCost';
import { useOrgId } from '@/src/hooks/useOrgId';
import { useRoleLabels } from '@/src/hooks/useRoleLabels';
import { makeLabourRateImportDescriptor } from '@/src/lib/import/labourRateDescriptor';

/** The import window of the labour rates. */
export function RateImport({ onClose }: { onClose: () => void }) {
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

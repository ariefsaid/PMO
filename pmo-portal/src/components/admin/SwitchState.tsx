import React from 'react';
import { useTranslation } from 'react-i18next';

/** The state word beside a settings switch, as drawn: Aktif or Nonaktif. It is not part of the switch's accessible name. */
export function SwitchState({ checked }: { checked: boolean }) {
  const { t } = useTranslation('administration');
  return <span className="text-control text-foreground">{checked ? t('setupWorkflows.on', 'On') : t('setupWorkflows.off', 'Off')}</span>;
}

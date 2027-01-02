import React from 'react';
import { useTranslation } from 'react-i18next';
import { formatTableMoney } from '@/src/lib/format';
import type { ProjectLabourCost } from '@/src/lib/projectFinances';

/** Says how much labour the project cost of a report holds. Nothing while the organisation does not count labour, or when it could not be added. */
export const LabourIncludedNote: React.FC<{ labour: ProjectLabourCost | undefined; currency: string | null }> = ({ labour, currency }) => {
  const { t } = useTranslation('workOrderPva');
  const amount = labour?.amount && currency ? formatTableMoney(labour.amount, currency) : null;
  return amount ? <p className="text-sm text-muted-foreground" data-testid="labour-included">{t('labourIncluded.amount', 'Project cost includes labour {{amount}}, hours times rate.', { amount })}</p> : null;
};

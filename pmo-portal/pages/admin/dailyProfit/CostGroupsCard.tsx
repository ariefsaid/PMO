import React from 'react';
import { useTranslation } from 'react-i18next';

/** The Administration card for the names and marks of the eight cost groups. It shows its heading only. Nothing in the app renders it. */
const CostGroupsCard: React.FC = () => {
  const { t } = useTranslation('dailyProfit');
  return (
    <section id="daily-profit-cost-groups" tabIndex={-1} className="grid scroll-mt-4 gap-3" aria-labelledby="daily-profit-cost-groups-heading">
      <h2 id="daily-profit-cost-groups-heading" className="text-group font-semibold tracking-[-0.01em]">{t('costGroups.title')}</h2>
    </section>
  );
};

export default CostGroupsCard;

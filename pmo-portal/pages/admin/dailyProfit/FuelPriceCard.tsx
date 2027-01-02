import React from 'react';
import { useTranslation } from 'react-i18next';

/** The Administration card for the fuel method, the fuel items and the price per litre. It shows its heading only. Nothing in the app renders it. */
const FuelPriceCard: React.FC = () => {
  const { t } = useTranslation('dailyProfit');
  return (
    <section id="daily-profit-fuel-cost" tabIndex={-1} className="grid scroll-mt-4 gap-3" aria-labelledby="daily-profit-fuel-cost-heading">
      <h2 id="daily-profit-fuel-cost-heading" className="text-group font-semibold tracking-[-0.01em]">{t('fuel.title')}</h2>
    </section>
  );
};

export default FuelPriceCard;

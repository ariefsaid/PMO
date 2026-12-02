import React from 'react';
import AdministrationExchangeRates from '../../AdministrationExchangeRates';

/** Administration › Exchange rates. Its own chunk (#3243). The rates page renders its own section heading. */
export default function ExchangeRatesPanel() {
  return (
    <div data-testid="administration-panel-exchange-rates" className="min-w-0">
      <AdministrationExchangeRates />
    </div>
  );
}

import React from 'react';
import { render, screen } from '@testing-library/react';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { setActiveLocale } from '@/src/lib/locale/activeLocale';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
import profitEn from '@/public/locales/en/dailyProfit.json';
import profitId from '@/public/locales/id/dailyProfit.json';
import salesEn from '@/public/locales/en/dailySales.json';
import salesId from '@/public/locales/id/dailySales.json';
import { LocationProbe } from '../LocationProbe.test-helpers';

/** Renders the daily profit screen with the shipped words of both languages and a router that shows its address. */
export function renderProfit(ui: React.ReactElement, url = '/daily-profit', lng: 'en' | 'id' = 'en') {
  const locale = lng === 'id' ? 'id-ID' : 'en-US';
  setActiveLocale({ locale, numberLocale: locale, timezone: 'Asia/Jakarta' });
  const i18n = i18next.createInstance();
  void i18n.init({
    lng, fallbackLng: 'en', ns: ['dailyProfit', 'dailySales'], defaultNS: 'dailyProfit', interpolation: { escapeValue: false }, initAsync: false,
    resources: { en: { dailyProfit: profitEn, dailySales: salesEn }, id: { dailyProfit: profitId, dailySales: salesId } },
  });
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientTestProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={[url]}>{ui}<LocationProbe /></MemoryRouter>
        </ToastProvider>
      </QueryClientTestProvider>
    </I18nextProvider>,
  );
}
export const address = () => screen.getByTestId('location').textContent ?? '';

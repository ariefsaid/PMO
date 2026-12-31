import React from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { LocationProbe } from './LocationProbe.test-helpers';
import { I18nextProvider } from 'react-i18next';
import i18next from 'i18next';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
import { ToastProvider } from '@/src/components/blocks/Toast';
import en from '@/public/locales/en/dailySales.json';
import id from '@/public/locales/id/dailySales.json';

/**
 * Test kit of the daily sales screen: the shipped catalogues of both languages (the screen words carry no inline
 * defaults, so a test reads what a person reads), a router that shows its address, and the query providers.
 */
export function i18nFor(lng: 'en' | 'id') {
  const instance = i18next.createInstance();
  void instance.init({ lng, fallbackLng: 'en', ns: ['dailySales'], defaultNS: 'dailySales', resources: { en: { dailySales: en }, id: { dailySales: id } }, interpolation: { escapeValue: false }, initAsync: false });
  return instance;
}

export function renderAt(ui: React.ReactElement, url = '/daily-sales', lng: 'en' | 'id' = 'en') {
  return render(
    <I18nextProvider i18n={i18nFor(lng)}>
      <QueryClientTestProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={[url]}>{ui}<LocationProbe /></MemoryRouter>
        </ToastProvider>
      </QueryClientTestProvider>
    </I18nextProvider>,
  );
}

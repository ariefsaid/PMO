import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { IndividualDecisionNotice } from './IndividualDecisionNotice';

describe('individual decision notice', () => {
  it.each([
    ['en', 'Bulk decisions are unavailable. Review each item separately.', 'Bulk purchase requests are unavailable. Request each item separately.'],
    ['id', 'Keputusan massal tidak tersedia. Tinjau setiap item satu per satu.', 'Permintaan pembelian massal tidak tersedia. Ajukan setiap item satu per satu.'],
  ])('uses the %s catalogue for decisions and purchase requests', async (locale, decision, purchase) => {
    const catalogue = JSON.parse(readFileSync(join(process.cwd(), `public/locales/${locale}/approvalInbox.json`), 'utf8'));
    const i18n = i18next.createInstance();
    await i18n.init({ lng: locale, resources: { [locale]: { approvalInbox: catalogue } }, interpolation: { escapeValue: false } });
    const view = render(<I18nextProvider i18n={i18n}><IndividualDecisionNotice /></I18nextProvider>);
    expect(screen.getByText(decision)).toBeInTheDocument();
    view.rerender(<I18nextProvider i18n={i18n}><IndividualDecisionNotice purchase /></I18nextProvider>);
    expect(screen.getByText(purchase)).toBeInTheDocument();
  });
});

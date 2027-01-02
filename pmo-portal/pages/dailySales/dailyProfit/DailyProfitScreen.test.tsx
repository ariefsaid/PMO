import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router';
import { COST_GROUP_KEYS } from '@/src/lib/dailyProfit/contract';
import en from '@/public/locales/en/dailyProfit.json';
import id from '@/public/locales/id/dailyProfit.json';
import refusalsEn from '@/public/locales/en/refusals.json';
import refusalsId from '@/public/locales/id/refusals.json';
import { DailyProfitScreen } from '../DailySales';

describe('daily profit page', () => {
  it.each([['en', en, 'Daily profit', 'No project to show for this period'], ['id', id, 'Laba harian', 'Tidak ada proyek untuk periode ini']] as const)('shows its title and the empty state of its list (%s)', (lng, words, title, empty) => {
    const i18n = i18next.createInstance();
    void i18n.init({ lng, ns: ['dailyProfit'], defaultNS: 'dailyProfit', resources: { [lng]: { dailyProfit: words } }, interpolation: { escapeValue: false }, initAsync: false });
    render(<I18nextProvider i18n={i18n}><MemoryRouter><DailyProfitScreen /></MemoryRouter></I18nextProvider>);
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByText(empty)).toBeInTheDocument();
  });
});

describe('daily profit words', () => {
  it.each([['English', en, refusalsEn], ['Indonesian', id, refusalsId]] as const)('the %s file names every cost group and gives a refusal one sentence', (_language, words, refusals) => {
    expect(Object.keys(words.groups).sort()).toEqual([...COST_GROUP_KEYS].sort());
    const coded = Object.fromEntries(Object.entries(refusals).filter(([code]) => code.startsWith('DP_')));
    expect(words.error).toEqual(coded);
  });
});

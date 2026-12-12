import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { I18nextProvider } from 'react-i18next';
import i18next from 'i18next';
import idCatalogue from '../../../public/locales/id/common.json';
import enCatalogue from '../../../public/locales/en/common.json';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

const h = vi.hoisted(() => ({
  enabled: true,
  live: true,
  published: 'survey-feedback' as string | null,
  show: vi.fn(),
  lookups: 0,
}));
vi.mock('@/src/hooks/useFeedbackSurveys', () => ({ useFeedbackSurveysEnabled: () => h.enabled }));
vi.mock('@/src/lib/analytics', () => ({
  surveysLive: () => h.live,
  findSurvey: (_k: string, done: (id: string | null) => void) => { h.lookups += 1; done(h.published); },
  showSurvey: (...a: unknown[]) => h.show(...a),
  buildSurveyContext: (p: string) => ({ module: 'projects', route: p }),
}));

import { FeedbackWidget } from './FeedbackWidget';

const mount = () =>
  render(
    <MemoryRouter initialEntries={['/projects']}>
      <FeedbackWidget />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.useFakeTimers();
  h.enabled = true;
  h.live = true;
  h.published = 'survey-feedback';
  h.show = vi.fn();
  h.lookups = 0;
});
afterEach(() => vi.useRealTimers());

describe('AC-PHO-105 Feedback button', () => {
  it('defers feedback survey lookup until first content', () => {
    const wrap = (ready: boolean) => <MemoryRouter><AfterFirstDataContext.Provider value={ready}><FeedbackWidget /></AfterFirstDataContext.Provider></MemoryRouter>;
    const view = render(wrap(false));
    expect(h.lookups).toBe(0);
    view.rerender(wrap(true));
    expect(h.lookups).toBe(1);
  });
  it('is always there when the org switch is on, analytics is live and the survey is published; it never opens by itself', () => {
    mount();
    expect(screen.getByRole('button', { name: 'Feedback' })).toBeInTheDocument();
    expect(h.show).not.toHaveBeenCalled();
  });

  it('opens the feedback survey beside the button with module and route context only', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Feedback' }));
    expect(h.show).toHaveBeenCalledWith('survey-feedback', { module: 'projects', route: '/projects' }, '#pmo-feedback-trigger');
  });

  it.each([
    ['the org Admin switched it off', () => (h.enabled = false)],
    ['the user opted out or analytics is off', () => (h.live = false)],
    ['the survey is not published yet', () => (h.published = null)],
  ])('is absent when %s', (_n, arrange) => {
    arrange();
    mount();
    expect(screen.queryByRole('button', { name: 'Feedback' })).toBeNull();
  });

  it('keeps looking for the survey while the analytics SDK finishes starting, then appears', () => {
    h.published = null;
    mount();
    expect(screen.queryByRole('button', { name: 'Feedback' })).toBeNull();
    h.published = 'survey-feedback';
    act(() => void vi.advanceTimersByTime(3000));
    expect(screen.getByRole('button', { name: 'Feedback' })).toBeInTheDocument();
  });

  it('shows the Indonesian label for an Indonesian-locale user', () => {
    const i18n = i18next.createInstance();
    void i18n.init({ lng: 'id', fallbackLng: 'en', defaultNS: 'common', resources: { id: { common: idCatalogue }, en: { common: enCatalogue } }, initImmediate: false });
    render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={['/projects']}>
          <FeedbackWidget />
        </MemoryRouter>
      </I18nextProvider>,
    );
    expect(screen.getByRole('button', { name: 'Masukan' })).toBeInTheDocument();
  });
});

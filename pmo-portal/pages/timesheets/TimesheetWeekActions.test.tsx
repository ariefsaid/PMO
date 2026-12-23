import React from 'react';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import commonId from '../../public/locales/id/common.json';
import timesheetsId from '../../public/locales/id/timesheets.json';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { TimesheetWeekActions } from './TimesheetWeekActions';

const base = { mode: 'desktop' as const, weekStartDate: new Date(2026, 11, 14), total: 38, dirty: true, editValid: true, canSubmit: true, hasHours: true, hasEntries: false, hasRows: true, saving: false, submitting: false, deleting: false, isReconciling: false, onSave: vi.fn(), onSubmit: vi.fn() };

describe('timesheet week actions', () => {
  afterEach(() => resetActiveLocale());
  it('names the localized hours and week in Indonesian', async () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'UTC' });
    const i18n = i18next.createInstance();
    await i18n.init({ lng: 'id', resources: { id: { common: commonId, timesheets: timesheetsId } }, defaultNS: 'common' });
    render(<I18nextProvider i18n={i18n}><TimesheetWeekActions {...base} total={13.5} /></I18nextProvider>);
    expect(screen.getByRole('button', { name: 'Kirim 13,5 jam minggu 51' })).toBeEnabled();
  });
  it('names the invalid-hours correction in Indonesian as in the approved picture', async () => {
    const i18n = i18next.createInstance();
    await i18n.init({ lng: 'id', resources: { id: { common: commonId, timesheets: timesheetsId } }, defaultNS: 'common' });
    render(<I18nextProvider i18n={i18n}><TimesheetWeekActions {...base} invalidHours editValid={false} canSubmit={false} /></I18nextProvider>);
    expect(screen.getByRole('button', { name: 'Kirim 38 jam minggu 51' })).toHaveAccessibleDescription('Perbaiki jam bertanda merah dulu');
  });
  it.each(['desktop', 'mobile'] as const)('names the hours and ISO week on %s', (mode) => {
    render(<TimesheetWeekActions {...base} mode={mode} />);
    const submit = screen.getByRole('button', { name: 'Submit 38 hours for week 51' });
    expect(submit).toBeEnabled();
    if (mode === 'mobile') expect(submit).toHaveClass('whitespace-normal', 'min-h-11');
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
  });
  it.each(['desktop', 'mobile'] as const)('explains invalid hours on %s and keeps submission disabled', (mode) => {
    render(<TimesheetWeekActions {...base} mode={mode} editValid={false} canSubmit={false} />);
    expect(screen.getByRole('button', { name: 'Submit 38 hours for week 51' })).toHaveAccessibleDescription('Fix the hours marked in red first');
    expect(screen.getByRole('button', { name: 'Submit 38 hours for week 51' })).toBeDisabled();
  });
  it('names the missing row and honours the work order guard', () => {
    const { rerender } = render(<TimesheetWeekActions {...base} total={0} hasRows={false} hasHours={false} canSubmit={false} />);
    expect(screen.getByRole('button', { name: 'Submit week 51' })).toHaveAccessibleDescription('Add a row and enter hours to submit');
    rerender(<TimesheetWeekActions {...base} canSubmit={false} spkMessage="Choose a work order." />);
    expect(screen.getByRole('button', { name: 'Submit 38 hours for week 51' })).toHaveAccessibleDescription('Choose a work order.');
    expect(screen.getByRole('button', { name: 'Submit 38 hours for week 51' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
  });
  it('names invalid hours even when an order is also missing', () => {
    render(<TimesheetWeekActions {...base} invalidHours editValid={false} canSubmit={false} spkMessage="Choose a work order." />);
    expect(screen.getByRole('button', { name: 'Submit 38 hours for week 51' })).toHaveAccessibleDescription('Fix the hours marked in red first');
  });
  it('uses the ISO week across a year boundary', () => {
    render(<TimesheetWeekActions {...base} weekStartDate={new Date(2024, 11, 30)} />);
    expect(screen.getByRole('button', { name: 'Submit 38 hours for week 1' })).toBeEnabled();
  });
  it.each(['desktop', 'mobile'] as const)('with no hours the bar names only the week, in Indonesian as drawn (%s)', async (mode) => {
    const i18n = i18next.createInstance();
    await i18n.init({ lng: 'id', resources: { id: { common: commonId, timesheets: timesheetsId } }, defaultNS: 'common' });
    render(<I18nextProvider i18n={i18n}><TimesheetWeekActions {...base} mode={mode} total={0} hasRows={false} hasHours={false} canSubmit={false} /></I18nextProvider>);
    expect(screen.getByRole('button', { name: 'Kirim minggu 51' })).toBeDisabled();
  });
  it.each(['desktop', 'mobile'] as const)('a failed save turns the save button into "Retry save" and keeps the hours message (%s)', (mode) => {
    render(<TimesheetWeekActions {...base} mode={mode} saveFailed statusText="Save failed. Your hours are kept." />);
    expect(screen.getByRole('button', { name: 'Retry save' })).toBeEnabled();
    expect(screen.getByTestId('timesheets-save-status')).toHaveTextContent('Save failed. Your hours are kept.');
  });
  it.each(['desktop', 'mobile'] as const)('while saving the save button says "Saving" (%s)', (mode) => {
    render(<TimesheetWeekActions {...base} mode={mode} saving />);
    expect(screen.getByRole('button', { name: 'Saving' })).toBeDisabled();
  });
});

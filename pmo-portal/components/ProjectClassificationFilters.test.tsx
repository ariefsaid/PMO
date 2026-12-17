import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ProjectClassificationFilters from './ProjectClassificationFilters';
import type { ProjectClassificationFilters as FilterValues } from '@/src/lib/projectClassification';

const rows = [{ service_line: 'Engineering', sector: 'Energy' }];

function setup(initial: FilterValues = {}) {
  const onChange = vi.fn();
  const ui = (value: FilterValues) => (
    <ProjectClassificationFilters rows={rows} value={value} onChange={onChange} panel={(fields) => fields} />
  );
  const view = render(ui(initial));
  return { onChange, rerenderWith: (value: FilterValues) => view.rerender(ui(value)) };
}

describe('ProjectClassificationFilters location box', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('AC-TAG-002 keeps typed location when other filters commit in separate renders', () => {
    const { onChange, rerenderWith } = setup();
    fireEvent.change(screen.getByLabelText('Filter by location'), { target: { value: 'West Java' } });
    // The URL-backed value catches up in two sequential commits (router transitions).
    act(() => rerenderWith({ serviceLine: 'Engineering' }));
    act(() => rerenderWith({ serviceLine: 'Engineering', sector: 'Energy' }));
    expect(screen.getByLabelText('Filter by location')).toHaveValue('West Java');
    act(() => { vi.advanceTimersByTime(300); });
    expect(onChange).toHaveBeenLastCalledWith({ location: 'West Java' });
  });

  it('AC-TAG-002 replaces typed text when an outside change moves the location', () => {
    const { onChange, rerenderWith } = setup();
    fireEvent.change(screen.getByLabelText('Filter by location'), { target: { value: 'West Java' } });
    act(() => rerenderWith({ location: 'Bali' }));
    expect(screen.getByLabelText('Filter by location')).toHaveValue('Bali');
    act(() => { vi.advanceTimersByTime(300); });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('AC-TAG-002 keeps text typed after the debounce fired while the URL catches up to the earlier emit', () => {
    const { onChange, rerenderWith } = setup();
    const box = screen.getByLabelText('Filter by location');
    fireEvent.change(box, { target: { value: 'West' } });
    act(() => { vi.advanceTimersByTime(300); });
    expect(onChange).toHaveBeenLastCalledWith({ location: 'West' });
    fireEvent.change(box, { target: { value: 'West Java' } });
    act(() => rerenderWith({ location: 'West' }));
    expect(box).toHaveValue('West Java');
  });

  it('AC-TAG-002 a resetToken bump cancels a pending location even when value.location never moves', () => {
    const onChange = vi.fn();
    const ui = (token: number) => <ProjectClassificationFilters rows={rows} value={{}} onChange={onChange} panel={(fields) => fields} resetToken={token} />;
    const view = render(ui(0));
    fireEvent.change(screen.getByLabelText('Filter by location'), { target: { value: 'Bali' } });
    act(() => view.rerender(ui(1)));
    expect(screen.getByLabelText('Filter by location')).toHaveValue('');
    act(() => { vi.advanceTimersByTime(500); });
    expect(onChange).not.toHaveBeenCalled();
  });
});


it('searches the observed service lines and sectors and emits the original labels', async () => {
  const onChange = vi.fn();
  const user = userEvent.setup();
  const labels = Array.from({ length: 110 }, (_, i) => ({ service_line: `Service ${i}`, sector: `Sector ${i}` }));
  render(<ProjectClassificationFilters rows={[...labels, { service_line: 'Wind engineering', sector: 'Offshore energy' }]}
    value={{ serviceLine: 'Retired service' }} onChange={onChange} panel={(fields) => fields} />);

  expect(screen.getByRole('combobox', { name: 'Filter by service line' })).toHaveTextContent('Retired service');
  for (const [field, search, label, patch] of [
    ['Filter by service line', 'Wind', 'Wind engineering', { serviceLine: 'Wind engineering' }],
    ['Filter by sector', 'Offshore', 'Offshore energy', { sector: 'Offshore energy' }],
  ] as const) {
    const trigger = screen.getByRole('combobox', { name: field });
    await user.click(trigger);
    const popup = within(await screen.findByRole('dialog', { name: field }));
    await user.click(popup.getByRole('combobox', { name: /^search /i }));
    await user.paste(search);
    await user.click(await popup.findByRole('option', { name: label }));
    expect(onChange).toHaveBeenLastCalledWith(patch);
  }
});

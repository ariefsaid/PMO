import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SettingsSaveAction, SettingsSaveProvider } from './SettingsSave';
import { useSettingsSaveEntry } from './settingsSaveContext';

function Setting({ name, write }: { name: string; write: (value: string) => Promise<void> }) {
  const [value, setValue] = useState('');
  const [saved, setSaved] = useState('');
  useSettingsSaveEntry({ dirty: value !== saved, invalid: value === 'invalid', reset: () => setValue(saved), save: async () => { await write(value); setSaved(value); } });
  return <label>{name}<input value={value} onChange={(e) => setValue(e.target.value)} /></label>;
}
function mount(first: (value: string) => Promise<void>, second: (value: string) => Promise<void>) {
  render(<SettingsSaveProvider><SettingsSaveAction /><Setting name="First" write={first} /><Setting name="Second" write={second} /></SettingsSaveProvider>);
}
describe('One settings-page save', () => {
  it('resets all changed drafts to their saved values without writing', () => {
    const first = vi.fn(); const second = vi.fn(); mount(first, second);
    fireEvent.change(screen.getByLabelText('First'), { target: { value: 'invalid' } });
    fireEvent.change(screen.getByLabelText('Second'), { target: { value: 'two' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByLabelText('First')).toHaveValue('');
    expect(screen.getByLabelText('Second')).toHaveValue('');
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeDisabled();
  });
  it('saves every changed setting once, leaving unchanged settings alone', async () => {
    const first = vi.fn().mockResolvedValue(undefined); const second = vi.fn().mockResolvedValue(undefined);
    mount(first, second);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('First'), { target: { value: 'one' } });
    fireEvent.change(screen.getByLabelText('Second'), { target: { value: 'two' } });
    expect(first).not.toHaveBeenCalled(); expect(second).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(second).toHaveBeenCalledWith('two'));
    expect(first).toHaveBeenCalledExactlyOnceWith('one');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
  });
  it('keeps a failed setting dirty and reports partial failure without hiding other writes', async () => {
    const first = vi.fn().mockRejectedValueOnce(new Error('readable failure')).mockResolvedValue(undefined); const second = vi.fn().mockResolvedValue(undefined);
    mount(first, second);
    fireEvent.change(screen.getByLabelText('First'), { target: { value: 'one' } });
    fireEvent.change(screen.getByLabelText('Second'), { target: { value: 'two' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Some changes were not saved');
    expect(second).toHaveBeenCalledExactlyOnceWith('two');
    expect(screen.getByLabelText('First')).toHaveValue('one');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(first).toHaveBeenCalledTimes(2));
    expect(second).toHaveBeenCalledTimes(1);
  });
  it('does not write any setting while one changed setting is invalid', () => {
    const first = vi.fn(); const second = vi.fn(); mount(first, second);
    fireEvent.change(screen.getByLabelText('First'), { target: { value: 'invalid' } });
    fireEvent.change(screen.getByLabelText('Second'), { target: { value: 'two' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(first).not.toHaveBeenCalled(); expect(second).not.toHaveBeenCalled();
  });
});

// Accounting and Projects keep inactive groups mounted under the same provider.
it('holds a hash navigation before a hidden group can be saved', async () => {
  const { MemoryRouter, Link, useLocation } = await import('react-router');
  const first = vi.fn().mockResolvedValue(undefined);
  function Groups() {
    const { hash } = useLocation();
    return <><Link to="#second">Second group</Link><div hidden={hash === '#second'}><Setting name="First group setting" write={first} /></div><div hidden={hash !== '#second'}>Second group content</div><SettingsSaveAction /></>;
  }
  render(<MemoryRouter initialEntries={['/administration/accounting#first']}><SettingsSaveProvider administration><Groups /></SettingsSaveProvider></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('First group setting'), { target: { value: 'unsaved' } });
  fireEvent.click(screen.getByRole('link', { name: 'Second group' }));
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Stay on this page' }));
  expect(screen.getByLabelText('First group setting')).toHaveValue('unsaved');
  fireEvent.click(screen.getByRole('link', { name: 'Second group' }));
  fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
  expect(screen.getByText('Second group content')).toBeVisible();
  expect(screen.getByLabelText('First group setting')).toHaveValue('');
  expect(first).not.toHaveBeenCalled();
});

it('locks both Administration actions during a slow save', async () => {
  const { MemoryRouter } = await import('react-router');
  let finish!: () => void;
  const write = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
  render(<MemoryRouter><SettingsSaveProvider administration><SettingsSaveAction /><Setting name="First" write={write} /></SettingsSaveProvider></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('First'), { target: { value: 'one' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Reset' })).toBeDisabled();
  finish();
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Saving…' })).not.toBeInTheDocument());
  expect(write).toHaveBeenCalledTimes(1);
});

it('holds browser back until the draft is discarded', async () => {
  const { createMemoryRouter, RouterProvider } = await import('react-router');
  const write = vi.fn();
  const router = createMemoryRouter([
    { path: '/previous', element: <p>Previous page</p> },
    { path: '/administration/projects', element: <SettingsSaveProvider administration><Setting name="Project setting" write={write} /></SettingsSaveProvider> },
  ], { initialEntries: ['/previous', '/administration/projects'], initialIndex: 1 });
  render(<RouterProvider router={router} />);
  fireEvent.change(screen.getByLabelText('Project setting'), { target: { value: 'draft' } });
  await router.navigate(-1);
  expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
  expect(await screen.findByText('Previous page')).toBeVisible();
  expect(write).not.toHaveBeenCalled();
});

it('publishes a refreshed refusal before the next layout consumer can submit the draft', () => {
  const write = vi.fn().mockResolvedValue(undefined);
  function Refresh({ blocked }: { blocked: boolean }) {
    useSettingsSaveEntry({ dirty: true, invalid: blocked, save: write });
    React.useLayoutEffect(() => {
      if (blocked) screen.getByRole('button', { name: 'Save' }).click();
    }, [blocked]);
    return null;
  }
  const panel = (blocked: boolean) => <SettingsSaveProvider><SettingsSaveAction /><Refresh blocked={blocked} /></SettingsSaveProvider>;
  const view = render(panel(false));
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  view.rerender(panel(true));
  expect(write).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
});

it.each(['invalid', 'busy', 'removed'] as const)('skips a later write that became %s during the first save', async (reason) => {
  let finish!: () => void;
  const first = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
  const second = vi.fn().mockResolvedValue(undefined);
  function Later({ blocked }: { blocked: boolean }) {
    useSettingsSaveEntry({
      dirty: true,
      busy: blocked && reason === 'busy',
      invalid: blocked && reason === 'invalid',
      save: second,
    });
    return null;
  }
  const panel = (blocked: boolean) => (
    <SettingsSaveProvider>
      <SettingsSaveAction />
      <Setting name="First" write={first} />
      {(!blocked || reason !== 'removed') && <Later blocked={blocked} />}
    </SettingsSaveProvider>
  );
  const view = render(panel(false));
  fireEvent.change(screen.getByLabelText('First'), { target: { value: 'one' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(first).toHaveBeenCalledTimes(1);
  view.rerender(panel(true));
  await React.act(async () => finish());
  expect(second).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent('Some changes were not saved');
  view.rerender(panel(false));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(second).toHaveBeenCalledTimes(1));
  expect(first).toHaveBeenCalledTimes(1);
});

it.each([true, false])('keeps a dismissible failure after every editor unmounts (administration=%s)', async (administration) => {
  const { MemoryRouter } = await import('react-router');
  let finish!: () => void;
  const first = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
  const second = vi.fn().mockResolvedValue(undefined);
  const panel = (visible: boolean) => (
    <MemoryRouter>
      <SettingsSaveProvider administration={administration}>
        <SettingsSaveAction />
        {visible && <Setting name="First" write={first} />}
        {visible && <Setting name="Second" write={second} />}
      </SettingsSaveProvider>
    </MemoryRouter>
  );
  const view = render(panel(true));
  fireEvent.change(screen.getByLabelText('First'), { target: { value: 'one' } });
  fireEvent.change(screen.getByLabelText('Second'), { target: { value: 'two' } });
  fireEvent.click(screen.getByRole('button', { name: administration ? 'Save changes' : 'Save' }));
  view.rerender(panel(false));
  await React.act(async () => finish());
  expect(second).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent('Some changes were not saved');
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(first).toHaveBeenCalledTimes(1);
});

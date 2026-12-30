import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
const h = vi.hoisted(() => ({ save: vi.fn(), may: true, failed: false, stored: { serviceLines: ['Engineering'], sectors: ['Energy'] } }));
vi.mock('@/src/hooks/useProjectClassificationOptions', () => ({ PROJECT_CLASSIFICATION_OPTIONS_KEY: 'project-classification-options', useProjectClassificationOptions: () => ({ data: h.failed ? undefined : h.stored, isError: h.failed, refetch: vi.fn() }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { orgSettings: { setProjectClassificationOptions: h.save } } }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.may }));
import OrgProjectClassificationOptions from './OrgProjectClassificationOptions';
const setup = () => render(<QueryClientProvider client={new QueryClient()}><ToastProvider><OrgProjectClassificationOptions /></ToastProvider></QueryClientProvider>);
beforeEach(() => { h.may = true; h.failed = false; h.stored = { serviceLines: ['Engineering'], sectors: ['Energy'] }; h.save.mockReset().mockResolvedValue(undefined); });
describe('AC-TAG-001 organization classification options', () => {
 it('edits both lists through the repository with trimmed unique labels', async () => {
  const user = userEvent.setup(); setup();
  await user.clear(screen.getByLabelText('Service lines')); await user.type(screen.getByLabelText('Service lines'), ' Engineering \nAdvisory\nEngineering');
  await user.click(screen.getByRole('button', { name: 'Save options' }));
  await waitFor(() => expect(h.save).toHaveBeenCalledWith({ serviceLines: ['Engineering', 'Advisory'] })); // only the changed list (#2989)
 });
 it('keeps the sectors a colleague changed while the service lines are edited (#2989)', async () => {
  const user = userEvent.setup(); const tree = () => <QueryClientProvider client={client}><ToastProvider><OrgProjectClassificationOptions /></ToastProvider></QueryClientProvider>;
  const client = new QueryClient(); const { rerender } = render(tree());
  await user.type(screen.getByLabelText('Service lines'), '\nAdvisory');
  h.stored = { serviceLines: ['Engineering'], sectors: ['Energy', 'Water'] };
  rerender(tree());
  expect(screen.getByLabelText('Sectors')).toHaveValue('Energy\nWater');
  expect(screen.getByLabelText('Service lines')).toHaveValue('Engineering\nAdvisory');
  await user.click(screen.getByRole('button', { name: 'Save options' }));
  await waitFor(() => expect(h.save).toHaveBeenCalledWith({ serviceLines: ['Engineering', 'Advisory'] }));
 });
 it('shows stored options without edit controls to non-Admins', () => { h.may = false; setup(); expect(screen.getByText('Engineering')).toBeVisible(); expect(screen.queryByRole('button', { name: 'Save options' })).toBeNull(); });
 it('shows a retry when reads fail instead of editing empty invented lists', () => { h.failed = true; setup(); expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible(); expect(screen.queryByLabelText('Service lines')).toBeNull(); });
 it('surfaces refused writes', async () => { h.save.mockRejectedValue(new Error('Save refused')); setup(); await userEvent.type(screen.getByLabelText('Service lines'), 'X'); await userEvent.click(screen.getByRole('button', { name: 'Save options' })); expect(await screen.findByText('Save refused')).toBeVisible(); });
 it('AC-TAG-001 disables Save until a list changes', async () => { setup(); const save = screen.getByRole('button', { name: 'Save options' }); expect(save).toBeDisabled(); await userEvent.type(screen.getByLabelText('Service lines'), 'X'); expect(save).toBeEnabled(); });
 it('AC-TAG-001 flags an option over 140 characters inline and blocks Save', async () => {
  setup(); await userEvent.type(screen.getByLabelText('Sectors'), 'y'.repeat(141));
  expect(screen.getByText('Use 140 characters or fewer.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save options' })).toBeDisabled();
 });
});

it('registers classification drafts with the Administration save bar and resets them', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  const { MemoryRouter } = await import('react-router');
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><ToastProvider><SettingsSaveProvider administration><OrgProjectClassificationOptions /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>);
  await userEvent.type(screen.getByLabelText('Service lines'), 'X');
  expect(screen.getByText('Changed')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  expect(h.save).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.queryByText('Changed')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Service lines')).toHaveValue('Engineering');
});

it('guards navigation away from a classification draft and discards it on request', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  const { MemoryRouter, Link, useLocation } = await import('react-router');
  function Groups() {
    const { hash } = useLocation();
    return <><Link to="#site">Site group</Link><div hidden={hash === '#site'}><OrgProjectClassificationOptions /></div><div hidden={hash !== '#site'}>Site content</div><SettingsSaveAction /></>;
  }
  render(<MemoryRouter initialEntries={['/administration/projects#numbering']}><QueryClientProvider client={new QueryClient()}><ToastProvider><SettingsSaveProvider administration><Groups /></SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>);
  await userEvent.type(screen.getByLabelText('Service lines'), 'X');
  await userEvent.click(screen.getByRole('link', { name: 'Site group' }));
  expect(screen.getByRole('alertdialog')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
  expect(screen.getByText('Site content')).toBeVisible();
  expect(screen.getByLabelText('Service lines')).toHaveValue('Engineering');
  expect(h.save).not.toHaveBeenCalled();
});

it('retains a failed classification draft for retry', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  const { MemoryRouter } = await import('react-router');
  h.save.mockRejectedValueOnce(new Error('Save refused'));
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}><ToastProvider><SettingsSaveProvider administration><OrgProjectClassificationOptions /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>);
  await userEvent.type(screen.getByLabelText('Service lines'), 'X');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Some changes were not saved. Try again.')).toBeVisible();
  expect(screen.getByLabelText('Service lines')).toHaveValue('EngineeringX');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(h.save).toHaveBeenCalledTimes(2));
});

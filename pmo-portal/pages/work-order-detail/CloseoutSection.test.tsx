import { beforeEach, describe, expect, it, vi } from 'vitest';
import { optionNames, pickOption } from '@/src/test/pickCombobox';
import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BahasaProvider } from '@/test/bahasa';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
import { AppError } from '@/src/lib/appError';
import type { WorkOrderCloseoutItem } from '@/src/lib/db/closeoutChecklist';

const h = vi.hoisted(() => ({
  role: 'Finance' as string,
  effectiveRole: null as string | null,
  items: undefined as unknown,
  state: { isError: false, refetch: vi.fn() },
  docs: [] as unknown[],
  registerReads: [] as boolean[], namedReads: [] as Array<{ ids: string[]; enabled: boolean }>,
  closer: null as { closedAt: string | null; closedByName: string | null } | null,
  attach: vi.fn(),
  complete: vi.fn(),
  assignOwner: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.effectiveRole ?? h.role }) }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await vi.importActual<typeof import('@/src/auth/policy')>('@/src/auth/policy');
  return { usePermission: () => (action: never, entity: never, ctx: Record<string, unknown> = {}) => can(action, entity, { realRole: h.role, ...ctx } as never) };
});
vi.mock('@/src/hooks/useCloseoutChecklist', () => ({
  useWorkOrderCloseoutItems: () => ({ data: h.items, ...h.state }),
  useWorkOrderCloser: () => ({ data: h.closer }),
  useCloseoutItemMutations: () => ({
    assignOwner: { mutateAsync: h.assignOwner, isPending: false },
    attachDocument: { mutateAsync: h.attach, isPending: false },
    completeItem: { mutateAsync: h.complete, isPending: false },
  }),
}));
vi.mock('@/src/hooks/useDocuments', () => ({
  useDocuments: (_p: string, enabled = true) => { h.registerReads.push(enabled); return { data: enabled ? h.docs : undefined, isPending: false, isError: false }; },
  useWorkOrderDocuments: (_p: string, _wo: string, ids: string[], enabled = true) => { h.namedReads.push({ ids, enabled }); return { data: enabled ? (h.docs as Array<{ id: string }>).filter((d) => ids.includes(d.id)) : undefined }; },
}));
import { CloseoutSection } from './CloseoutSection';

const doc = (id: string, title: string, status = 'Approved', file: string | null = `o/p/${id}/f.pdf`) => ({ id, title, status, file_path: file });
const item = (p: Partial<WorkOrderCloseoutItem> & Pick<WorkOrderCloseoutItem, 'id' | 'position' | 'name'>): WorkOrderCloseoutItem => ({
  required: true, startedOn: null, doneOn: null, documentId: null, doneBy: null, doneByName: null, targetDays: null, dueOn: null,
  dependsOnId: null, ...p,
});

function items(): WorkOrderCloseoutItem[] {
  return [
    item({ id: 'i1', position: 1, name: 'Item one', startedOn: '2026-03-01', doneOn: '2026-03-04', documentId: 'd1', doneBy: 'u1', doneByName: 'Dewi Finance' }),
    item({ id: 'i2', position: 2, name: 'Item two', startedOn: '2026-03-04', documentId: 'd2' }),
    item({ id: 'i3', position: 3, name: 'Item three', required: false }),
  ];
}

function renderIt(props: Partial<React.ComponentProps<typeof CloseoutSection>> = {}) {
  render(<QueryClientProvider client={new QueryClient()}><AuthContext.Provider value={{} as AuthContextValue}><MemoryRouter><CloseoutSection workOrderId="w1" projectId="p1" status="Issued" today="2026-03-11" {...props} /></MemoryRouter></AuthContext.Provider></QueryClientProvider>);
  return userEvent.setup();
}

beforeEach(() => {
  h.registerReads.length = 0; h.namedReads.length = 0;
  h.role = 'Finance'; h.effectiveRole = null; h.assignOwner.mockClear();
  h.items = items();
  h.state = { isError: false, refetch: vi.fn() };
  h.docs = [doc('d1', 'Certificate A'), doc('d2', 'Letter B'), doc('d3', 'Draft note', 'Draft'), doc('d4', 'No file yet', 'Approved', null)];
  h.closer = null;
  h.attach.mockReset().mockResolvedValue(undefined);
  h.complete.mockReset().mockResolvedValue(undefined);
});

describe('CloseoutSection', () => {
  it('AC-WCO-011 shows each item in order with its age, document, date and person, and how many required items remain', () => {
    renderIt();
    const rows = within(screen.getByRole('list', { name: 'Close-out checklist' })).getAllByRole('listitem', { name: /./ });
    expect(rows.map((li) => li.getAttribute('aria-label'))).toEqual(['Item one', 'Item two', 'Item three']);
    expect(within(rows[0]).getByText('Done 4 Mar 2026')).toBeInTheDocument();
    expect(within(rows[0]).getByText('3 days')).toBeInTheDocument();
    expect(within(rows[0]).getByRole('link', { name: 'Certificate A' })).toHaveAttribute('href', '/projects/p1/documents?open=d1');
    expect(within(rows[0]).getByText('Marked done by Dewi Finance')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Current')).toBeInTheDocument();
    expect(within(rows[1]).getByText('7 days')).toBeInTheDocument();
    expect(within(rows[2]).getByText('optional')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Current')).toBeInTheDocument(); // an optional item never waits
    expect(screen.getByTestId('closeout-summary')).toHaveTextContent('Required items not done: 1');
  });

  it('W7 names the attached documents by id and reads the whole register only when an item opens', async () => {
    const user = renderIt();
    expect(h.registerReads.every((enabled) => enabled === false)).toBe(true);
    expect(h.namedReads.at(-1)).toEqual({ ids: ['d1', 'd2'], enabled: true });
    expect(screen.getByRole('link', { name: 'Certificate A' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Update Item two' }));
    expect(h.registerReads.at(-1)).toBe(true);
  });

  it('AC-WCO-011 Finance marks the current item done with its document and the chosen date', async () => {
    const user = renderIt();
    await user.click(screen.getByRole('button', { name: 'Update Item two' }));
    await user.click(screen.getByRole('button', { name: 'Mark Item two done' }));
    expect(h.complete).toHaveBeenCalledWith({ itemId: 'i2', doneOn: '2026-03-11' });
  });

  it('AC-WCO-003 an item with no document offers only issued or approved documents with a file, and attaches the pick', async () => {
    h.items = [item({ id: 'i1', position: 1, name: 'Item one', startedOn: '2026-03-01' })];
    const user = renderIt();
    expect(screen.queryByRole('button', { name: /Mark Item one done/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Update Item one' }));
    const select = screen.getByRole('combobox', { name: 'Project documents' });
    const offered = await optionNames(select);
    expect(offered).toHaveLength(2);
    expect(offered[0]).toMatch(/^Certificate A/);
    await pickOption(select, /^Letter B/);
    await user.click(screen.getByRole('button', { name: 'Attach to Item one' }));
    expect(h.attach).toHaveBeenCalledWith({ itemId: 'i1', documentId: 'd2' });
  });

  it('AC-WCO-013 a refusal from the database is explained in words', async () => {
    h.complete.mockRejectedValue(new AppError('x', 'item-blocked'));
    const user = renderIt();
    await user.click(screen.getByRole('button', { name: 'Update Item two' }));
    await user.click(screen.getByRole('button', { name: 'Mark Item two done' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Complete the item this one waits for first.');
  });

  it('AC-WCO-013 an item that records no dependency is current, and a later item waits for the one it names', async () => {
    h.items = [
      item({ id: 'i1', position: 1, name: 'Item one', startedOn: '2026-03-01' }),
      item({ id: 'i3', position: 3, name: 'Item three', startedOn: '2026-03-01' }),
      item({ id: 'i2', position: 2, name: 'Item two', startedOn: '2026-03-01', dependsOnId: 'i1' }),
    ];
    const user = renderIt();
    const row = (name: string) => within(screen.getByRole('list', { name: 'Close-out checklist' })).getByRole('listitem', { name });
    expect(within(row('Item three')).getByText('Current')).toBeInTheDocument();
    expect(within(row('Item two')).getByText('Waiting')).toBeInTheDocument();
    expect(within(row('Item two')).getByTestId('closeout-blocked-i2')).toHaveTextContent('Waits for Item one');
    // The blocked item says what it waits for and offers no way to record it; the item with no dependency can be recorded.
    await user.click(within(row('Item two')).getByRole('button', { name: 'Update Item two' }));
    const drawer = within(screen.getByRole('dialog', { name: 'Item two' }));
    expect(drawer.getByText('Waits for Item one · required')).toBeInTheDocument();
    expect(drawer.queryByRole('button', { name: 'Mark Item two done' })).toBeNull();
    await user.keyboard('{Escape}');
    expect(within(row('Item three')).getByRole('button', { name: 'Update Item three' })).toBeInTheDocument();
  });

  it('AC-WCO-011 once every required item is done it says the work order can be closed', () => {
    h.items = items().map((i) => (i.required ? { ...i, doneOn: '2026-03-05', documentId: 'd1' } : i));
    renderIt();
    expect(screen.getByTestId('closeout-summary')).toHaveTextContent('Every required item is done. This work order can be closed.');
  });

  it('FR-WCO-031 an Executive sees the checklist but no recording controls', () => {
    h.role = 'Executive';
    renderIt();
    expect(screen.getByRole('list', { name: 'Close-out checklist' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mark/ })).toBeNull();
  });

  it('FR-WCO-021 a closed work order shows who closed it and when', () => {
    h.closer = { closedAt: '2026-03-12T08:00:00Z', closedByName: 'Budi PM' };
    renderIt({ status: 'Closed' });
    expect(screen.getByTestId('closeout-summary')).toHaveTextContent('Closed 12 Mar 2026 by Budi PM.');
  });

  it('FR-WCO-012 a work order that is no longer issued shows the record without controls', () => {
    renderIt({ status: 'Closed' });
    expect(screen.queryByRole('button', { name: /Mark/ })).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('NFR-WCO-001 outside the auth and query providers it renders nothing', () => {
    render(<MemoryRouter><CloseoutSection workOrderId="w1" projectId="p1" status="Issued" /></MemoryRouter>);
    expect(screen.queryByText('Close-out checklist')).toBeNull();
  });

  it('NFR-WCO-001 a work order with no checklist shows no section at all', () => {
    h.items = [];
    renderIt();
    expect(screen.queryByText('Close-out checklist')).toBeNull();
  });

  it('shows a retry when the checklist cannot be read', async () => {
    h.items = undefined;
    h.state = { isError: true, refetch: vi.fn() };
    const user = renderIt();
    await user.click(screen.getByRole('button', { name: /retry/i }));
    expect(h.state.refetch).toHaveBeenCalled();
  });

  it('AC-CTD-010 an open item past its due day reads Overdue with the due day', () => {
    h.items = [item({ id: 'i1', position: 1, name: 'Item one', startedOn: '2026-03-01', targetDays: 5, dueOn: '2026-03-10' })];
    renderIt(); // the organisation's day is 2026-03-11
    const row = within(screen.getByRole('list', { name: 'Close-out checklist' })).getAllByRole('listitem')[0];
    expect(within(row).getByTestId('closeout-overdue-i1')).toHaveTextContent('Overdue · due 10 Mar 2026');
  });

  it('AC-CTD-010 an item due today, a done item and an untargeted item are not marked overdue', () => {
    h.items = [
      item({ id: 'i1', position: 1, name: 'Item one', startedOn: '2026-03-01', targetDays: 10, dueOn: '2026-03-11' }),
      item({ id: 'i2', position: 2, name: 'Item two', startedOn: '2026-03-01', targetDays: 1, dueOn: '2026-03-02', doneOn: '2026-03-02', documentId: 'd1' }),
      item({ id: 'i3', position: 3, name: 'Item three', startedOn: '2026-03-01' }),
    ];
    renderIt();
    expect(screen.queryByTestId('closeout-overdue-i1')).toBeNull();
    expect(screen.queryByTestId('closeout-overdue-i2')).toBeNull();
    // The open, targeted item still carries its target; the done and the untargeted item say nothing about a day.
    expect(screen.getByTestId('closeout-due-i1')).toHaveTextContent('Due 11 Mar 2026');
    expect(screen.queryByTestId('closeout-due-i2')).toBeNull();
    expect(screen.queryByTestId('closeout-due-i3')).toBeNull();
  });

  it('AC-CTD-010 a checklist with no targets reads exactly as before', () => {
    h.items = items();
    renderIt();
    expect(screen.queryByTestId('closeout-due-i1')).toBeNull();
    expect(screen.queryByTestId('closeout-due-i2')).toBeNull();
    expect(screen.getByTestId('closeout-summary')).toHaveTextContent('Required items not done: 1');
  });
});

it('AC-SITE-012 Admin can name the owner on an already issued checklist item', async () => {
 h.role='Admin';
 const user=renderIt();
 await user.click(screen.getByRole('button',{name:'Update Item two'}));
 await user.selectOptions(within(screen.getByRole('dialog',{name:'Item two'})).getByRole('combobox',{name:'Owner job role'}),'construction_manager');
 expect(h.assignOwner).toHaveBeenCalledWith({itemId:'i2',ownerRole:'construction_manager'});
});

it('AC-SITE-012 an Admin viewing as an Engineer cannot assign a close-out owner', () => {
 h.role='Admin'; h.effectiveRole='Engineer';
 renderIt();
 expect(screen.queryAllByRole('combobox',{name:'Owner job role'})).toHaveLength(0);
 expect(h.assignOwner).not.toHaveBeenCalled();
});

describe('#3845 a close-out item says who completes it', () => {
  const show = (locale: 'en' | 'id', status = 'Issued') => render(
    <BahasaProvider locale={locale} namespaces={['closeout']}><QueryClientProvider client={new QueryClient()}><AuthContext.Provider value={{} as AuthContextValue}><MemoryRouter>
      <CloseoutSection workOrderId="w1" projectId="p1" status={status} today="2026-03-11" />
    </MemoryRouter></AuthContext.Provider></QueryClientProvider></BahasaProvider>);
  const owned = () => [
    item({ id: 'i1', position: 1, name: 'Item one', doneOn: '2026-03-04', ownerJobRole: 'quantity_surveyor' }),
    item({ id: 'i2', position: 2, name: 'Item two', startedOn: '2026-03-04', ownerJobRole: 'quantity_surveyor' }),
    item({ id: 'i3', position: 3, name: 'Item three', ownerJobRole: 'quantity_surveyor', dependsOnId: 'i2' }),
  ];

  it.each([
    ['en', 'Only Quantity Surveyor, Finance, an Admin or the project manager completes this item.'],
    ['id', 'Hanya pemegang peran Juru Ukur Kuantitas, Finance, Admin atau manajer proyek yang menyelesaikan butir ini.'],
  ] as const)('names the owner role under the current item only (%s)', (locale, text) => {
    h.role = 'Engineer'; h.items = owned();
    show(locale);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByTestId('closeout-who-i2')).toHaveTextContent(text);
  });

  it.each([
    ['en', 'Only Finance, an Admin or the project manager completes this item.'],
    ['id', 'Hanya Finance, Admin atau manajer proyek yang menyelesaikan butir ini.'],
  ] as const)('leaves the owner out when the item has none (%s)', (locale, text) => {
    h.role = 'Engineer'; h.items = [item({ id: 'i2', position: 1, name: 'Item two' })];
    show(locale);
    expect(screen.getByTestId('closeout-who-i2')).toHaveTextContent(text);
  });

  it('says nothing to a person who has the button, or who views as another role', () => {
    const { unmount } = show('en');
    expect(screen.queryByTestId(/closeout-who/)).toBeNull();
    unmount();
    h.role = 'Admin'; h.effectiveRole = 'Engineer';
    show('en');
    expect(screen.queryByTestId(/closeout-who/)).toBeNull();
  });

  it.each([
    ['en', 'Items are completed while the work order is Issued. It is Cancelled now.'],
    ['id', 'Butir diisi saat Perintah kerja berstatus Diterbitkan. Sekarang: Dibatalkan.'],
  ] as const)('says once, to any role, that the work order is not Issued (%s)', (locale, text) => {
    h.items = owned();
    show(locale, 'Cancelled');
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByTestId('closeout-not-issued')).toHaveTextContent(text);
  });

  it('a refused read says the role does not see the list, with no Retry', () => {
    h.items = undefined; h.state = { isError: true, error: { code: '42501' }, refetch: vi.fn() } as never;
    show('en');
    expect(screen.getByRole('status')).toHaveTextContent('Your role does not see close-out checklist. Ask an admin for access.');
    expect(screen.queryByRole('button')).toBeNull();
  });
});

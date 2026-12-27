import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

// The hooks consume the repository seam (ADR-0017), not the DAL directly.
const { contact, meeting } = vi.hoisted(() => ({
  contact: {
    list: vi.fn(),
    listByCompany: vi.fn(),
    listActivitiesPage: vi.fn(),
    listActivitiesForCompanyPage: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    archive: vi.fn(),
    delete: vi.fn(),
    createActivity: vi.fn(),
    deleteActivity: vi.fn(),
  },
  meeting: { listForContact: vi.fn() },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { contact, meeting } }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Admin' }),
}));

import {
  useContacts,
  useContact,
  useContactsByCompany,
  useContactActivities,
  useContactMeetings,
  useCompanyActivities,
  useContactMutations,
} from './useContacts';

const wrap = (client: QueryClient) =>
  function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };

const freshClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

const contactInput = {
  company_id: 'co1',
  full_name: 'Jane Doe',
  title: null,
  email: null,
  phone: null,
  notes: null,
};

const activityInput = {
  contact_id: 'ct1',
  kind: 'Call' as const,
  subject: 'Hi',
  body: null,
  occurred_at: '2026-06-14T00:00:00.000Z',
  company_id: null,
  project_id: null,
};

beforeEach(() => {
  Object.values(contact).forEach((fn) => fn.mockReset());
  meeting.listForContact.mockReset();
  contact.list.mockResolvedValue([{ id: 'ct1', full_name: 'Jane Doe' }]);
  contact.get.mockResolvedValue({ id: 'ct1', full_name: 'Jane Doe', company_id: 'co1' });
  contact.listByCompany.mockResolvedValue([{ id: 'ct1', full_name: 'Jane Doe' }]);
  contact.listActivitiesPage.mockResolvedValue({ rows: [{ id: 'a1', kind: 'Call' }], nextCursor: null });
  contact.create.mockResolvedValue({ id: 'ct2', full_name: 'Jane Doe' });
  contact.update.mockResolvedValue(undefined);
  contact.archive.mockResolvedValue(undefined);
  contact.delete.mockResolvedValue(undefined);
  contact.createActivity.mockResolvedValue({ id: 'a2', kind: 'Call' });
});

describe('useContacts', () => {
  it('keys by [contacts, orgId] and returns contact rows', async () => {
    const { result } = renderHook(() => useContacts(), { wrapper: wrap(freshClient()) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.[0].full_name).toBe('Jane Doe');
    expect(contact.list).toHaveBeenCalled();
  });
});

describe('useContact (single record — CW-4b /contacts/:id)', () => {
  it("CW-4b: keys by ['contact', orgId, id] and returns the single contact via repository.get", async () => {
    const { result } = renderHook(() => useContact('ct1'), { wrapper: wrap(freshClient()) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.full_name).toBe('Jane Doe');
    expect(contact.get).toHaveBeenCalledWith('ct1');
  });

  it('CW-4b: stays disabled (no fetch) when the id is undefined', () => {
    const { result } = renderHook(() => useContact(undefined), { wrapper: wrap(freshClient()) });
    expect(result.current.fetchStatus).toBe('idle');
    expect(contact.get).not.toHaveBeenCalled();
  });
});

describe('useContactsByCompany', () => {
  it('queries the repository with the company id when enabled', async () => {
    const { result } = renderHook(() => useContactsByCompany('co1'), { wrapper: wrap(freshClient()) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(contact.listByCompany).toHaveBeenCalledWith('co1');
  });

  it('stays disabled (no fetch) when no company id is given', async () => {
    const { result } = renderHook(() => useContactsByCompany(null), { wrapper: wrap(freshClient()) });
    expect(result.current.fetchStatus).toBe('idle');
    expect(contact.listByCompany).not.toHaveBeenCalled();
  });
});

describe('useContactActivities', () => {
  it('queries the newest page of activities for a contact when enabled', async () => {
    const { result } = renderHook(() => useContactActivities('ct1'), { wrapper: wrap(freshClient()) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(contact.listActivitiesPage).toHaveBeenCalledWith('ct1', null);
    expect(result.current.data).toEqual([{ id: 'a1', kind: 'Call' }]);
    expect(result.current.hasNextPage).toBe(false);
  });

  it('stays disabled when no contact id is given', () => {
    const { result } = renderHook(() => useContactActivities(undefined), { wrapper: wrap(freshClient()) });
    expect(result.current.fetchStatus).toBe('idle');
    expect(contact.listActivitiesPage).not.toHaveBeenCalled();
  });

  it('fetchNextPage continues from the cursor and appends older rows; nothing is dropped', async () => {
    const cursor = { occurred_at: '2026-06-01T00:00:00+00:00', id: 'a1' };
    contact.listActivitiesPage
      .mockResolvedValueOnce({ rows: [{ id: 'a1' }], nextCursor: cursor })
      .mockResolvedValueOnce({ rows: [{ id: 'a0' }], nextCursor: null });
    const { result } = renderHook(() => useContactActivities('ct1'), { wrapper: wrap(freshClient()) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.hasNextPage).toBe(true);
    await act(async () => {
      await result.current.fetchNextPage();
    });
    expect(contact.listActivitiesPage).toHaveBeenLastCalledWith('ct1', cursor);
    await waitFor(() => expect(result.current.data?.map((r) => r.id)).toEqual(['a1', 'a0']));
    expect(result.current.hasNextPage).toBe(false);
  });
});

describe('useContactMeetings (DD-MTG-6)', () => {
  it('loads one bounded contact page and requests older meetings only on demand', async () => {
    const firstRows = Array.from({ length: 25 }, (_, i) => ({ id: `m${i}` }));
    meeting.listForContact
      .mockResolvedValueOnce({ rows: firstRows, hasMore: true })
      .mockResolvedValueOnce({ rows: [{ id: 'm25' }], hasMore: false });
    const { result } = renderHook(() => useContactMeetings('ct1'), { wrapper: wrap(freshClient()) });

    await waitFor(() => expect(result.current.data).toHaveLength(25));
    expect(result.current.hasNextPage).toBe(true);
    expect(meeting.listForContact).toHaveBeenCalledWith('ct1', 0);

    await act(async () => {
      await result.current.fetchNextPage();
    });

    await waitFor(() => expect(result.current.data).toHaveLength(26));
    expect(meeting.listForContact).toHaveBeenLastCalledWith('ct1', 25);
    expect(result.current.hasNextPage).toBe(false);
  });
});

describe('useCompanyActivities', () => {
  it('reads the newest page by company id in one call, without the contact list', async () => {
    contact.listActivitiesForCompanyPage.mockResolvedValue({ rows: [{ id: 'a9' }], nextCursor: null });
    const { result } = renderHook(() => useCompanyActivities('co1'), { wrapper: wrap(freshClient()) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(contact.listActivitiesForCompanyPage).toHaveBeenCalledWith('co1', null);
    expect(contact.listByCompany).not.toHaveBeenCalled();
    expect(result.current.data).toEqual([{ id: 'a9' }]);
  });

  it('stays disabled with no company id', () => {
    const { result } = renderHook(() => useCompanyActivities(undefined), { wrapper: wrap(freshClient()) });
    expect(result.current.fetchStatus).toBe('idle');
    expect(contact.listActivitiesForCompanyPage).not.toHaveBeenCalled();
  });

  it('logging an activity refetches the loaded timeline so the new row is on top', async () => {
    contact.listActivitiesForCompanyPage
      .mockResolvedValueOnce({ rows: [{ id: 'old' }], nextCursor: null })
      .mockResolvedValue({ rows: [{ id: 'new' }, { id: 'old' }], nextCursor: null });
    contact.createActivity.mockResolvedValue({ id: 'new' });
    const client = freshClient();
    const { result } = renderHook(
      () => ({ acts: useCompanyActivities('co1'), mut: useContactMutations() }),
      { wrapper: wrap(client) },
    );
    await waitFor(() => expect(result.current.acts.isSuccess).toBe(true));
    await act(async () => {
      await result.current.mut.logActivity.mutateAsync(activityInput);
    });
    await waitFor(() => expect(result.current.acts.data?.map((r) => r.id)).toEqual(['new', 'old']));
  });
});

describe('timeline mutations with several pages loaded', () => {
  it.each(['logActivity', 'deleteActivity'] as const)(
    '%s drops the loaded older pages and refetches from the top (stale cursors would skip or repeat a row)',
    async (name) => {
      const cursor = { occurred_at: '2026-06-01T00:00:00+00:00', id: 'p1-last' };
      let stale = true;
      contact.listActivitiesPage.mockImplementation(async (_id: string, c: unknown) => {
        if (!stale) return { rows: [{ id: 'fresh' }, { id: 'p1-last' }], nextCursor: cursor };
        return c ? { rows: [{ id: 'p2' }], nextCursor: null } : { rows: [{ id: 'p1-last' }], nextCursor: cursor };
      });
      contact.createActivity.mockResolvedValue({ id: 'fresh' });
      contact.deleteActivity.mockResolvedValue(undefined);
      const client = freshClient();
      const { result } = renderHook(
        () => ({ acts: useContactActivities('ct1'), mut: useContactMutations() }),
        { wrapper: wrap(client) },
      );
      await waitFor(() => expect(result.current.acts.isSuccess).toBe(true));
      act(() => {
        void result.current.acts.fetchNextPage();
      });
      await waitFor(() => expect(result.current.acts.data).toHaveLength(2));
      contact.listActivitiesPage.mockClear();
      stale = false;
      await act(async () => {
        if (name === 'logActivity') await result.current.mut.logActivity.mutateAsync(activityInput);
        else await result.current.mut.deleteActivity.mutateAsync('x');
      });
      await waitFor(() => expect(result.current.acts.data?.map((r) => r.id)).toEqual(['fresh', 'p1-last']));
      expect(contact.listActivitiesPage.mock.calls.every(([, c]) => c === null)).toBe(true);
    },
  );
});

describe('useContactMutations', () => {
  it('create invokes the repository and invalidates the contacts query', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useContactMutations(), { wrapper: wrap(client) });
    await act(async () => {
      await result.current.create.mutateAsync(contactInput);
    });
    expect(contact.create).toHaveBeenCalledWith(contactInput);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['contacts'] });
  });

  it('#2888 update invalidates the record history', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useContactMutations(), { wrapper: wrap(client) });
    await act(async () => { await result.current.update.mutateAsync({ id: 'ct1', input: contactInput }); });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['record-history', 'org-1'] });
  });

  it('update invokes the repository with id + input', async () => {
    const { result } = renderHook(() => useContactMutations(), { wrapper: wrap(freshClient()) });
    await act(async () => {
      await result.current.update.mutateAsync({ id: 'ct1', input: contactInput });
    });
    expect(contact.update).toHaveBeenCalledWith('ct1', contactInput, undefined);
  });

  it('archive invokes the repository with the id', async () => {
    const { result } = renderHook(() => useContactMutations(), { wrapper: wrap(freshClient()) });
    await act(async () => {
      await result.current.archive.mutateAsync('ct1');
    });
    expect(contact.archive).toHaveBeenCalledWith('ct1');
  });

  it('remove invokes the repository with the id', async () => {
    const { result } = renderHook(() => useContactMutations(), { wrapper: wrap(freshClient()) });
    await act(async () => {
      await result.current.remove.mutateAsync('ct1');
    });
    expect(contact.delete).toHaveBeenCalledWith('ct1');
  });

  it('logActivity stamps logged_by from the current user and invalidates the timeline', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useContactMutations(), { wrapper: wrap(client) });
    await act(async () => {
      await result.current.logActivity.mutateAsync(activityInput);
    });
    expect(contact.createActivity).toHaveBeenCalledWith(activityInput, 'u1');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['crm-activities'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['contacts'] });
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BahasaProvider } from '@/test/bahasa';

const h = vi.hoisted(() => ({ own: [] as boolean[], candidates: [] as boolean[], canEdit: true, current: null as string | null | undefined, mutate: vi.fn(), asked: [] as string[], cause: null as unknown, currentError: false, peopleError: false, peoplePending: false, fetching: false, retry: vi.fn(),
  people: [{ id: 'p1', name: 'Eli Engineer', status: 'active' }, { id: 'p2', name: 'Pia Manager', status: 'active' }] as Array<{ id: string; name: string; status: string }> }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string, entity: string) => { h.asked.push(`${action} ${entity}`); return h.canEdit; } }));
vi.mock('@/src/hooks/useWorkOrderResponsible', () => ({
  useWorkOrderResponsiblePerson: (_id: string, enabled = true) => { h.own.push(enabled); return { data: h.currentError ? undefined : h.current, isError: h.currentError, error: h.currentError ? h.cause : null, refetch: h.retry }; },
  useResponsibleCandidates: (enabled: boolean) => { h.candidates.push(enabled); return { data: !enabled || h.peopleError || h.peoplePending ? undefined : h.people, isError: h.peopleError, isFetching: h.fetching, refetch: h.retry }; },
  useSetResponsiblePerson: () => ({ mutate: h.mutate, isPending: false, isError: false, error: null }),
}));

import { ResponsiblePersonSection } from './ResponsiblePersonSection';

describe('AC-UW-011 the work order names its responsible person', () => {
  it.each(['currentError', 'peopleError'] as const)('retries %s without showing an assigned person as not set', async (key) => {
    h.canEdit = false; h.current = 'p2'; h[key] = true;
    try {
      const view = render(<ResponsiblePersonSection workOrderId="w1" />);
      expect(screen.queryByText(/Not set/)).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
      expect(h.retry).toHaveBeenCalled();
      h[key] = false;
      view.rerender(<ResponsiblePersonSection workOrderId="w1" />);
      expect(screen.getByText('Pia Manager')).toBeInTheDocument();
    } finally { h[key] = false; }
  });
  beforeEach(() => { h.canEdit = true; h.current = null; h.mutate.mockClear(); h.own.length = 0; h.candidates.length = 0;
    h.people = [{ id: 'p1', name: 'Eli Engineer', status: 'active' }, { id: 'p2', name: 'Pia Manager', status: 'active' }]; });
  it('#3404 does not offer a person who has left, but keeps a named one visible, marked inactive', () => {
    h.current = 'p3';
    h.people = [
      { id: 'p1', name: 'Eli Engineer', status: 'active' },
      { id: 'p2', name: 'Pia Manager', status: 'active' },
      { id: 'p3', name: 'Gone Gina', status: 'disabled' },
      { id: 'p4', name: 'Gone Gus', status: 'disabled' },
    ];
    render(<ResponsiblePersonSection workOrderId="w1" />);
    const field = screen.getByLabelText('Site engineer for this work order');
    const options = within(field).getAllByRole('option').map((o) => o.textContent);
    expect(options).toContain('Eli Engineer');
    expect(options).not.toContain('Gone Gus');
    expect(options.join(' | ')).toContain('Gone Gina');
    expect(options.join(' | ')).toContain('Inactive');
  });
  it('lets someone who can edit the work order name or clear the site engineer', async () => {
    render(<ResponsiblePersonSection workOrderId="w1" />);
    const field = screen.getByLabelText('Site engineer for this work order');
    expect(field).toHaveValue('');
    await userEvent.selectOptions(field, 'p1');
    expect(h.mutate).toHaveBeenCalledWith('p1');
  });
  it('tells a reader who the person is, or that it is not set and who sets it', () => {
    h.canEdit = false; h.current = 'p2';
    const { rerender } = render(<ResponsiblePersonSection workOrderId="w1" />);
    expect(screen.getByText('Pia Manager')).toBeInTheDocument();
    expect(screen.queryByLabelText('Site engineer for this work order')).not.toBeInTheDocument();
    h.current = null;
    rerender(<ResponsiblePersonSection workOrderId="w1" />);
    expect(screen.getByText('Not set. Ask a project manager to name the site engineer.')).toBeInTheDocument();
  });
  describe('#3845 why the field is read only', () => {
    const show = (locale: 'en' | 'id') => render(<BahasaProvider locale={locale} namespaces={['workOrders']}><ResponsiblePersonSection workOrderId="w1" /></BahasaProvider>);
    it.each([
      ['en', 'Only Admin, Executive, Project Manager and Finance name the site engineer.'],
      ['id', 'Hanya Admin, Eksekutif, Manajer Proyek dan Finance yang menunjuk insinyur lapangan.'],
    ] as const)('names who may set it (%s)', (locale, text) => {
      h.canEdit = false; h.current = 'p2'; h.asked.length = 0;
      show(locale);
      expect(screen.getByText('Pia Manager')).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent(text);
      expect(h.asked).toContain('edit workOrderResponsible');
    });
    it('adds no second line while nobody is named, and none for a role that may set it', () => {
      h.canEdit = false;
      const view = show('en');
      expect(screen.queryByRole('status')).toBeNull();
      view.unmount();
      h.canEdit = true; h.current = 'p2';
      show('en');
      expect(screen.queryByText(/^Only Admin/)).toBeNull();
    });
    it('a refused read says the role does not see it, with no Retry', () => {
      h.canEdit = false; h.currentError = true; h.cause = { code: '42501' };
      try {
        show('en');
        expect(screen.getByRole('status')).toHaveTextContent('Your role does not see responsible person. Ask an admin for access.');
        expect(screen.queryByRole('button')).toBeNull();
      } finally { h.currentError = false; h.cause = null; }
    });
  });
  it('renders nothing until the value is read', () => {
    h.current = undefined;
    const { container } = render(<ResponsiblePersonSection workOrderId="w1" />);
    expect(container).toBeEmptyDOMElement();
  });
  it('reads nothing of its own when the record already carries the person: the list waits for the editor to open the choice', async () => {
    render(<ResponsiblePersonSection workOrderId="w1" responsiblePersonId={null} />);
    expect(h.own.every((on) => on === false)).toBe(true);
    expect(h.candidates.every((on) => on === false)).toBe(true);
    await userEvent.click(screen.getByLabelText('Site engineer for this work order'));
    expect(h.candidates.at(-1)).toBe(true);
  });
  it('W8 shows the name the record carries, with the Inactive mark, and reads no list until the field opens', async () => {
    h.canEdit = true; h.people = [];
    render(<ResponsiblePersonSection workOrderId="w1" responsiblePersonId="p3" responsiblePerson={{ full_name: 'Gone Gina', status: 'disabled' }} />);
    expect(h.candidates.every((on) => on === false)).toBe(true);
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Gone Gina · Inactive');
    await userEvent.click(screen.getByLabelText('Site engineer for this work order'));
    expect(h.candidates.at(-1)).toBe(true);
  });
  it('reads the list at once when the record names a person but not their name, so the name can be shown', () => {
    h.canEdit = false;
    render(<ResponsiblePersonSection workOrderId="w1" responsiblePersonId="p2" />);
    expect(h.candidates.at(-1)).toBe(true);
    expect(screen.getByText('Pia Manager')).toBeInTheDocument();
  });
  describe('a saved person the list has not named yet', () => {
    it.each([true, false])('says it is loading, never Not set, and keeps the saved choice (editable=%s)', (canEdit) => {
      h.canEdit = canEdit; h.current = 'p2'; h.peoplePending = true;
      try {
        render(<ResponsiblePersonSection workOrderId="w1" responsiblePersonId="p2" />);
        expect(screen.queryByText(/Not set|Belum diatur/, { ignore: 'option' })).not.toBeInTheDocument();
        expect(screen.queryByText('p2')).not.toBeInTheDocument();
        expect(screen.getAllByText('Loading the site engineer…').length).toBeGreaterThan(0);
        if (canEdit) {
          const field = screen.getByLabelText('Site engineer for this work order');
          expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Loading the site engineer…');
          expect(field).toBeDisabled();
        }
      } finally { h.peoplePending = false; }
    });
    it.each([true, false])('says unavailable, not Not set, when the list lacks them (editable=%s)', (canEdit) => {
      h.canEdit = canEdit; h.current = 'p9';
      render(<ResponsiblePersonSection workOrderId="w1" responsiblePersonId="p9" />);
      expect(screen.queryByText(/Not set/, { ignore: 'option' })).not.toBeInTheDocument();
      expect(screen.queryByText('p9')).not.toBeInTheDocument();
      expect(screen.getAllByText('The saved site engineer is not available to show.').length).toBeGreaterThan(0);
      if (canEdit) expect(screen.getByRole('option', { selected: true })).toHaveTextContent('The saved site engineer is not available to show.');
    });
    it('still reserves Not set for a confirmed null', () => {
      h.current = null;
      render(<ResponsiblePersonSection workOrderId="w1" responsiblePersonId={null} />);
      expect(screen.getByLabelText('Site engineer for this work order')).toHaveValue('');
      expect(screen.getByRole('option', { name: 'Not set' })).toBeInTheDocument();
    });
    it('retries a failed list once while a retry is already running', async () => {
      h.canEdit = false; h.current = 'p2'; h.peopleError = true; h.fetching = true; h.retry.mockClear();
      try {
        render(<ResponsiblePersonSection workOrderId="w1" responsiblePersonId="p2" />);
        await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
        expect(h.retry).not.toHaveBeenCalled();
      } finally { h.peopleError = false; h.fetching = false; }
    });
  });
});

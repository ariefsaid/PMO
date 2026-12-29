import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { pickOption } from '@/src/test/pickCombobox';
import { ErpCompanyModal } from './ErpCompanyModal';

const open = () => {
  const onClose = vi.fn();
  render(
    <ErpCompanyModal
      companies={[{ name: 'Example Company' }]}
      isCompaniesPending={false}
      isCompaniesError={false}
      onRefetchCompanies={vi.fn()}
      loading={false}
      error={null}
      onSelectionChange={vi.fn()}
      onSubmit={vi.fn()}
      onClose={onClose}
    />,
  );
  return onClose;
};

describe('ErpCompanyModal unsaved work (#2080)', () => {
  it('closes without a question while no Company is chosen', async () => {
    const onClose = open();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('asks before a chosen Company is dropped', async () => {
    const onClose = open();
    await pickOption(screen.getByRole('combobox', { name: 'Company' }), /Example Company/);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('ErpCompanyModal error (#2082)', () => {
  it('the summary link leads to the Company choice, which carries the error', async () => {
    const Host = () => {
      const [error, setError] = useState<string | null>(null);
      return <ErpCompanyModal companies={[{ name: 'Example Company' }]} isCompaniesPending={false} isCompaniesError={false} onRefetchCompanies={vi.fn()}
        loading={false} error={error} onSelectionChange={() => setError(null)} onSubmit={() => setError('Activation refused')} onClose={vi.fn()} />;
    };
    render(<Host />);
    const company = screen.getByRole('combobox', { name: 'Company' });
    await pickOption(company, /Example Company/);
    await userEvent.click(screen.getByRole('button', { name: 'Activate' }));
    await waitFor(() => expect(company).toHaveFocus());
    expect(company).toHaveAttribute('aria-invalid', 'true');
    expect(company).toHaveAccessibleDescription('Activation refused');
    act(() => company.blur());
    await userEvent.click(screen.getByRole('link', { name: 'Activation refused' }));
    expect(company).toHaveFocus();
  });
});

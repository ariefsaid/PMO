import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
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

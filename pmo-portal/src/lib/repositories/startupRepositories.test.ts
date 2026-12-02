import { expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ adminLoaded: vi.fn(), ownershipLoaded: vi.fn(), expenseLoaded: vi.fn(), listClaims: vi.fn(), listOwn: vi.fn() }));
vi.mock('@/src/lib/db/adminUsers', () => { mocks.adminLoaded(); return {}; });
vi.mock('@/src/lib/db/expenseClaims', () => { mocks.expenseLoaded(); return { listExpenseClaims: mocks.listClaims }; });
vi.mock('@/src/lib/db/externalDomainOwnership', () => { mocks.ownershipLoaded(); return { listOwnExternalDomainOwnership: mocks.listOwn }; });

it('home startup adapters avoid protected reads and unrelated implementation evaluation', async () => {
  const { repositories } = await import('./index');
  expect(mocks.ownershipLoaded).toHaveBeenCalledTimes(1);
  const rows = [{ domain: 'sales_invoices', owner: 'native' }];
  mocks.listOwn.mockResolvedValue(rows);
  await expect(repositories.externalDomainOwnership.listOwn()).resolves.toBe(rows);
  expect(mocks.adminLoaded).not.toHaveBeenCalled();
  expect(mocks.expenseLoaded).not.toHaveBeenCalled();
  expect(mocks.listClaims).not.toHaveBeenCalled();
  const claims = [{ id: 'claim-1' }];
  mocks.listClaims.mockResolvedValue(claims);
  await expect(repositories.expenseClaim.list({ status: 'Submitted' })).resolves.toBe(claims);
  expect(mocks.expenseLoaded).toHaveBeenCalledTimes(1);
});

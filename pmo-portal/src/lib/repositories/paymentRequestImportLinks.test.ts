import { beforeEach, expect, it, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { functions: { invoke } } }));
import { checkPaymentRequestImportLinks } from './paymentRequestImportLinks';

beforeEach(() => invoke.mockReset());

it('asks for the links of one import and answers what is left', async () => {
  const answer = { checked: 200, reached: 190, not_reached: 10, remaining: 12 };
  invoke.mockResolvedValue({ data: answer, error: null });
  await expect(checkPaymentRequestImportLinks('batch-1')).resolves.toEqual(answer);
  expect(invoke).toHaveBeenCalledWith('payment-request-import-links', { body: { batch_id: 'batch-1' } });
});

it('fails when the function is out of reach or answers something else', async () => {
  invoke.mockResolvedValueOnce({ data: null, error: new Error('offline') });
  await expect(checkPaymentRequestImportLinks('batch-1')).rejects.toThrow('offline');
  invoke.mockResolvedValueOnce({ data: {}, error: null });
  await expect(checkPaymentRequestImportLinks('batch-1')).rejects.toMatchObject({ code: 'LINK_CHECK_FAILED' });
});

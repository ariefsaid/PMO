import { describe, expect, it, vi } from 'vitest';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc } }));
import { documentRepository } from './documents';

describe('document register paging', () => {
  it('makes one server read for each requested page and keeps the server total', async () => {
    rpc.mockResolvedValueOnce({ data: { rows: [{ id: 'a' }], total: 3 }, error: null })
      .mockResolvedValueOnce({ data: { rows: [{ id: 'b' }], total: 3 }, error: null });
    const options = { page: 1, pageSize: 1, search: '', category: '', status: '', source: '', sortKey: 'title', sortDirection: 'asc', grouped: false } as const;
    const first = await documentRepository.listRegisterPage('project', options);
    const second = await documentRepository.listRegisterPage('project', { ...options, page: 2 });
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenNthCalledWith(1, 'project_document_register_page', { p_project_id: 'project', p_options: options });
    expect(rpc).toHaveBeenNthCalledWith(2, 'project_document_register_page', { p_project_id: 'project', p_options: { ...options, page: 2 } });
    expect(first.total).toBe(3);
    expect(second.total).toBe(3);
    expect(first.rows[0].id).toBe('a');
    expect(second.rows[0].id).toBe('b');
  });
});

import { describe, expect, it, vi } from 'vitest';
import type { QueryClient } from '@tanstack/react-query';
import { invalidateTaskProjections } from './taskQueryKeys';

describe('work-order task projections', () => {
  it('invalidates work-order task lists when a project task changes', () => {
    const invalidateQueries = vi.fn();
    invalidateTaskProjections({ invalidateQueries } as unknown as QueryClient, 'org', 'project');
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['tasks', 'org', 'work-order'] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['projects-money', 'org', 'list-health'] });
  });

  it('#3249 the work order page\'s open-task count rides its record read, so a task write refreshes that read', () => {
    const invalidateQueries = vi.fn();
    invalidateTaskProjections({ invalidateQueries } as unknown as QueryClient, 'org');
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['work-order', 'org'] });
  });
});

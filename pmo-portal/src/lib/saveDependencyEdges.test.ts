import { describe, expect, it, vi } from 'vitest';
import { saveDependencyEdges } from './saveDependencyEdges';

const batch = <T,>(run: () => Promise<T>) => run();

describe('saveDependencyEdges', () => {
  it('sends the requests together (four at a time) inside one batch', async () => {
    let live = 0; let peak = 0;
    const slow = async () => { live += 1; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 5)); live -= 1; };
    const run = vi.fn(batch);
    await saveDependencyEdges(run as typeof batch, { add: ['a', 'b', 'c', 'd', 'e'], remove: ['f', 'g'] }, slow, slow);
    expect(run).toHaveBeenCalledTimes(1);
    expect(peak).toBe(4);
  });
  it('does no batch and no request when nothing changed', async () => {
    const run = vi.fn(batch);
    await saveDependencyEdges(run as typeof batch, { add: [], remove: [] }, vi.fn(), vi.fn());
    expect(run).not.toHaveBeenCalled();
  });
  it('lets the other requests finish, then throws the first failure', async () => {
    const add = vi.fn(async (id: string) => { if (id === 'b') throw new Error('refused'); });
    const remove = vi.fn(async () => undefined);
    await expect(saveDependencyEdges(batch, { add: ['a', 'b', 'c'], remove: ['x'] }, add, remove)).rejects.toThrow('refused');
    expect(add).toHaveBeenCalledTimes(3);
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

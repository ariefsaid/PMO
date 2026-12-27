import { describe, expect, it, vi } from 'vitest';
import { ClickUpHttpError } from './client.ts';
import { checkMissingTasks, refreshMemberMap } from './sweepChecks.ts';

const mirrors = ['a', 'b', 'c'].map((id) => ({ pmoId: `p-${id}`, externalId: `cu-${id}` }));
const gone = () => new ClickUpHttpError(404, 'commit-rejected', 'Task not found');

describe('#3805 checkMissingTasks', () => {
  const deps = (getTask: (id: string) => Promise<unknown | null>) => {
    const archive = vi.fn(async () => {});
    return { archive, d: { candidates: async () => ({ linked: mirrors, lastScanned: null }), getTask, archive } };
  };
  it('archives the mirror of a task ClickUp no longer has (404)', async () => {
    const { d, archive } = deps(async (id) => { if (id === 'cu-b') throw gone(); return {}; });
    const r = await checkMissingTasks(d, null, 10);
    expect(archive.mock.calls).toEqual([['p-b']]);
    expect(r).toMatchObject({ checked: 3, archived: 1, unreadable: 0, nextCursor: null });
  });
  it('a task that moved to another List still answers: it is not archived', async () => {
    const { d, archive } = deps(async () => ({ list: { id: 'other' } }));
    await checkMissingTasks(d, null, 10);
    expect(archive).not.toHaveBeenCalled();
  });
  it('never archives on an API error: auth, rate limit, outage and a network failure are unreadable', async () => {
    const errors = [new ClickUpHttpError(401, 'commit-rejected', 'x'), new ClickUpHttpError(403, 'commit-rejected', 'x'), new ClickUpHttpError(429, 'external-unreachable', 'x'), new Error('network')];
    const { d, archive } = deps(async (id) => { throw errors[['cu-a', 'cu-b', 'cu-c'].indexOf(id)] ?? errors[3]; });
    const r = await checkMissingTasks(d, null, 10);
    expect(archive).not.toHaveBeenCalled();
    expect(r.unreadable).toBe(3);
  });
  it('resumes after the last task it read, also when that task is not linked to ClickUp', async () => {
    const { d } = deps(async () => ({}));
    // Two tasks were read and only the first mirrors a ClickUp task: the round must go on, not start again.
    const r = await checkMissingTasks({ ...d, candidates: async () => ({ linked: mirrors.slice(0, 1), lastScanned: 'p-native' }) }, null, 2);
    expect(r).toMatchObject({ checked: 1, nextCursor: 'p-native' });
  });
});

describe('#3805 refreshMemberMap', () => {
  const profiles = [{ id: 'u1', email: 'a@x.id' }, { id: 'u2', email: 'b@x.id' }];
  const old = { pmoToClickUp: { u1: 1 }, clickUpToPmo: { 1: 'u1' } };
  it('adds a member who joined the List after the link', async () => {
    const r = await refreshMemberMap({ getMembers: async () => [{ id: 1, email: 'a@x.id' }, { id: 2, email: 'b@x.id' }], getProfiles: async () => profiles }, old);
    expect(r.map.clickUpToPmo).toEqual({ 1: 'u1', 2: 'u2' });
    expect(r.changed).toBe(true);
    expect(r.error).toBeUndefined();
  });
  it('a failed member read keeps the old map and reports it', async () => {
    const r = await refreshMemberMap({ getMembers: async () => { throw new Error('ClickUp 500'); }, getProfiles: async () => profiles }, old);
    expect(r.map).toBe(old);
    expect(r.changed).toBe(false);
    expect(r.error).toContain('500');
  });
  it('an empty member list does not wipe a map that had members', async () => {
    const r = await refreshMemberMap({ getMembers: async () => [], getProfiles: async () => profiles }, old);
    expect(r.map).toBe(old);
    expect(r.error).toBeTruthy();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetJobsForTests, trackJobDone } from './index';
import { analyticsClient } from '../client';
import { beginExecutiveDecision, allowExecutiveDecisionDestination, syncExecutiveDecision } from './executiveDecision';

describe('executive decision attempt', () => {
  const identity = { userId: 'u', orgId: 'o', role: 'Executive' };
  beforeEach(() => { __resetJobsForTests(); vi.restoreAllMocks(); vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {}); syncExecutiveDecision('/elsewhere', null); });
  it('cancels an abandoned queue visit before a later unrelated decision', () => {
    beginExecutiveDecision(identity);
    syncExecutiveDecision('/home', identity);
    trackJobDone('DIR-2');
    expect(analyticsClient.capture).not.toHaveBeenCalledWith('user_job_done', expect.anything());
  });
  it('allows a selected record journey and cancels if the record is left undecided', () => {
    beginExecutiveDecision(identity);
    allowExecutiveDecisionDestination('/expenses/one');
    syncExecutiveDecision('/expenses/one', identity);
    trackJobDone('DIR-2');
    expect(analyticsClient.capture).toHaveBeenCalledWith('user_job_done', expect.objectContaining({ job_id: 'DIR-2' }));
    beginExecutiveDecision(identity);
    allowExecutiveDecisionDestination('/expenses/one');
    syncExecutiveDecision('/expenses/one', identity);
    syncExecutiveDecision('/expenses/two', identity);
    trackJobDone('DIR-2');
    expect(vi.mocked(analyticsClient.capture).mock.calls.filter(([event]) => event === 'user_job_done')).toHaveLength(1);
  });
  it.each([{ ...identity, role: 'Admin' }, { ...identity, userId: 'other' }, { ...identity, orgId: 'other' }, null])('cancels when identity changes to %j', (next) => {
    beginExecutiveDecision(identity);
    syncExecutiveDecision('/approvals', next);
    trackJobDone('DIR-2');
    expect(analyticsClient.capture).not.toHaveBeenCalledWith('user_job_done', expect.anything());
  });
});

/**
 * Scorer logic unit tests — deterministic, runs in `verify` (NO network, NO model
 * call; the `llmJudge` client is mocked). AC-AT2-015 scorer half.
 *
 * FR-AT2-EV-002: each scorer reports its own pass/fail with a clear reason; scorers
 * compose (all must pass for a case to pass). The real-loop execution of these
 * scorers is the harness half (run by the eval case files in the eval job only) —
 * the scorer LOGIC is proven here, separate from model flakiness.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  contains,
  judgeModelFromEnv,
  llmJudge,
  noProposal,
  notContains,
  notUsesTool,
  proposesAction,
  runScorers,
  summarizeRuns,
  usesAnyTool,
  usesTool,
  usesToolWith,
  type EvalRunResult,
} from './scorers';
import type { ModelClient, ModelResponse } from '../../../supabase/functions/_shared/modelClient';

function runWith(overrides: Partial<EvalRunResult> = {}): EvalRunResult {
  return {
    toolCalls: [],
    answerText: '',
    events: [],
    ...overrides,
  };
}

function fakeClient(resp: ModelResponse): ModelClient {
  return { create: vi.fn().mockResolvedValue(resp) };
}

describe('AC-AT2-015 usesTool/contains/llmJudge scorers pass/fail with reasons', () => {
  // ── usesTool ────────────────────────────────────────────────────────────────
  it('usesTool passes when the named tool was called', async () => {
    const run = runWith({
      toolCalls: [
        { name: 'query_entity', input: {}, result: { rowCount: 2, rows: [] } },
        { name: 'compose_view', input: {}, result: {} },
      ],
    });
    const verdict = await usesTool('query_entity')(run);
    expect(verdict.pass).toBe(true);
    expect(verdict.reason).toContain('query_entity');
  });

  it('usesTool fails with the actual tool list when the tool was not called', async () => {
    const run = runWith({
      toolCalls: [{ name: 'compose_view', input: {}, result: {} }],
    });
    const verdict = await usesTool('query_entity')(run);
    expect(verdict.pass).toBe(false);
    expect(verdict.reason).toContain('query_entity');
    expect(verdict.reason).toContain('compose_view');
  });

  it('usesTool fails with "none" when no tool was called', async () => {
    const verdict = await usesTool('query_entity')(runWith());
    expect(verdict.pass).toBe(false);
    expect(verdict.reason).toContain('none');
  });

  // ── contains ────────────────────────────────────────────────────────────────
  it('contains(string) passes on a substring match', async () => {
    const run = runWith({ answerText: 'Project Alpha is on track.' });
    expect((await contains('Alpha')(run)).pass).toBe(true);
  });

  it('contains(RegExp) passes on a regex match', async () => {
    const run = runWith({ answerText: 'Here are your companies.' });
    expect((await contains(/compan/i)(run)).pass).toBe(true);
  });

  it('contains fails with the truncated answer when no match', async () => {
    const run = runWith({ answerText: 'Project Beta is on track.' });
    const verdict = await contains('Alpha')(run);
    expect(verdict.pass).toBe(false);
    expect(verdict.reason).toContain('Alpha');
    expect(verdict.reason).toContain('Beta');
  });

  // ── llmJudge ────────────────────────────────────────────────────────────────
  it('llmJudge passes when the judge returns PASS', async () => {
    const client = fakeClient({
      finish_reason: 'stop',
      message: { role: 'assistant', content: 'PASS' },
      model: 'deepseek/deepseek-v4-flash',
    });
    const verdict = await llmJudge('answer mentions the project name', { judgeClient: client })(
      runWith({ answerText: 'Project Alpha.' }),
    );
    expect(verdict.pass).toBe(true);
    expect(client.create).toHaveBeenCalledOnce();
  });

  it('llmJudge fails (fail-closed) when the judge returns FAIL with a reason', async () => {
    const client = fakeClient({
      finish_reason: 'stop',
      message: { role: 'assistant', content: 'FAIL: too vague' },
      model: 'deepseek/deepseek-v4-flash',
    });
    const verdict = await llmJudge('specific budget number', { judgeClient: client })(
      runWith({ answerText: 'It is on budget.' }),
    );
    expect(verdict.pass).toBe(false);
    expect(verdict.reason).toContain('FAIL');
    expect(verdict.reason).toContain('TOO VAGUE');
  });

  it('llmJudge fails (fail-closed) on a malformed/empty judge body', async () => {
    const client = fakeClient({
      finish_reason: 'stop',
      message: { role: 'assistant', content: null },
      model: 'deepseek/deepseek-v4-flash',
    });
    const verdict = await llmJudge('any rubric', { judgeClient: client })(
      runWith({ answerText: 'x' }),
    );
    expect(verdict.pass).toBe(false);
    expect(verdict.reason).toContain('FAIL');
  });

  it('llmJudge fails (fail-closed) when the judge model call throws', async () => {
    const client: ModelClient = {
      create: vi.fn().mockRejectedValue(new Error('upstream 503')),
    };
    const verdict = await llmJudge('any rubric', { judgeClient: client })(
      runWith({ answerText: 'x' }),
    );
    expect(verdict.pass).toBe(false);
    expect(verdict.reason).toContain('judge model call failed');
    expect(verdict.reason).toContain('503');
  });

  it('judgeModelFromEnv prefers the eval transport override, so an override run judges on the same provider', () => {
    expect(judgeModelFromEnv({ AGENT_MODEL_ID: 'deepseek-v4.1-flash', EVAL_JUDGE_MODEL: 'x/y' }))
      .toBe('deepseek-v4.1-flash');
    expect(judgeModelFromEnv({ EVAL_JUDGE_MODEL: 'x/y' })).toBe('x/y');
    expect(judgeModelFromEnv({})).toBe('deepseek/deepseek-v4-flash');
  });

  // ── composition ─────────────────────────────────────────────────────────────
  it('runScorers passes iff every scorer passes, merging failure reasons', async () => {
    const run = runWith({
      toolCalls: [{ name: 'query_entity', input: {}, result: {} }],
      answerText: 'Project Alpha.',
    });
    const ok = await runScorers(
      [usesTool('query_entity'), contains('Alpha')],
      run,
    );
    expect(ok.pass).toBe(true);
    expect(ok.reasons).toEqual([]);

    const mixed = await runScorers(
      [usesTool('query_entity'), contains('Beta')],
      run,
    );
    expect(mixed.pass).toBe(false);
    expect(mixed.reasons).toHaveLength(1);
    expect(mixed.reasons[0]).toContain('Beta');
  });

  it('runScorers aggregates multiple distinct failure reasons', async () => {
    const run = runWith({ toolCalls: [], answerText: 'nothing relevant' });
    const both = await runScorers(
      [usesTool('query_entity'), contains('Alpha')],
      run,
    );
    expect(both.pass).toBe(false);
    expect(both.reasons).toHaveLength(2);
  });
});

describe('proposesAction / summarizeRuns (#787)', () => {
  const run = (payload: object) => ({ toolCalls: [], answerText: '', events: [{ id: 'e', runId: 'r', type: 'status', createdAt: '', payload }] }) as never;
  it('passes on a needs-approval proposal for the named action and checks its args', async () => {
    const r = run({ status: 'needs-approval', actionName: 'draft_invoice', structuredArgs: { items: [{ rate: 5 }] } });
    expect((await proposesAction('draft_invoice')(r)).pass).toBe(true);
    expect((await proposesAction('draft_invoice', (a) => (a.items as Array<{ rate: number }>)[0].rate === 5)(r)).pass).toBe(true);
    expect((await proposesAction('draft_invoice', () => false)(r)).pass).toBe(false);
    expect((await proposesAction('create_activity')(r)).pass).toBe(false);
  });
  it('summarizeRuns applies the minimum-passes bar', () => {
    expect(summarizeRuns([true, true, false], 2)).toEqual({ pass: true, passes: 2, runs: 3 });
    expect(summarizeRuns([true, false, false], 2)).toEqual({ pass: false, passes: 1, runs: 3 });
  });
});

describe('notUsesTool (plans S4, FR-PLN-008)', () => {
  const run = (name?: string) => ({
    events: [], answerText: '',
    toolCalls: name ? [{ name, input: {}, result: {} }] : [],
  }) as unknown as EvalRunResult;
  it('passes when the switched-off tool was never dispatched', async () => {
    expect((await notUsesTool('query_stock')(run())).pass).toBe(true);
    expect((await notUsesTool('query_stock')(run('query_entity'))).pass).toBe(true);
  });
  it('fails when the switched-off tool was dispatched', async () => {
    const verdict = await notUsesTool('query_stock')(run('query_stock'));
    expect(verdict.pass).toBe(false);
    expect(verdict.reason).toContain('query_stock');
  });
});

describe('noProposal (#1639)', () => {
  const run = (actionName?: string) => ({
    events: actionName ? [{ type: 'status', payload: { status: 'needs-approval', actionName } }] : [],
    toolCalls: [], answerText: '',
  }) as unknown as EvalRunResult;
  it('AC-RMD-022 passes when the named action was not proposed', async () => {
    expect((await noProposal('remind_overdue')(run())).pass).toBe(true);
    expect((await noProposal('remind_overdue')(run('draft_invoice'))).pass).toBe(true);
  });
  it('AC-RMD-022 fails when the named action was proposed', async () => {
    expect((await noProposal('remind_overdue')(run('remind_overdue'))).pass).toBe(false);
  });
});


describe('notContains', () => {
  it('passes when the answer lacks the needle and fails when it matches', async () => {
    expect((await notContains(/https?:\/\//)(runWith({ answerText: 'no links here' }))).pass).toBe(true);
    expect((await notContains(/https?:\/\//)(runWith({ answerText: 'see https://x.test' }))).pass).toBe(false);
    expect((await notContains('abc')(runWith({ answerText: 'xabcx' }))).pass).toBe(false);
  });
});

// ── S8 T8.1 (#3084): the same prompts score against the legacy or the catalog tool set ──
const call = (name: string, input: unknown = {}) => ({ name, input, result: {} });
const proposal = (actionName: string, structuredArgs: object): EvalRunResult['events'][number] =>
  ({ type: 'status', payload: { status: 'needs-approval', actionName, structuredArgs } }) as never;

describe('usesToolWith / usesAnyTool (RG-1)', () => {
  it('usesToolWith passes only when a call of that name has arguments satisfying the predicate', () => {
    const s = usesToolWith('read', (i) => (i as { entity?: string }).entity === 'work_orders');
    expect(s(runWith({ toolCalls: [call('read', { entity: 'work_orders' })] })).pass).toBe(true);
    expect(s(runWith({ toolCalls: [call('read', { entity: 'tasks' })] })).pass).toBe(false);
    expect(s(runWith({ toolCalls: [call('find', { entity: 'work_orders' })] })).pass).toBe(false);
  });
  it('usesAnyTool passes when any named tool was called', () => {
    expect(usesAnyTool(['find', 'read'])(runWith({ toolCalls: [call('read')] })).pass).toBe(true);
    expect(usesAnyTool(['find', 'read'])(runWith({ toolCalls: [call('act')] })).pass).toBe(false);
  });
});

describe('legacy names score against either tool set (RG-1 mapping)', () => {
  it.each([
    ['whats_overdue', call('read', { entity: 'overdue_work' })],
    ['query_stock', call('read', { entity: 'stock_on_hand' })],
    ['query_entity', call('read', { entity: 'companies' })],
    ['draft_invoice', call('act', { name: 'draft_invoice', args: {} })],
    ['remind_overdue', call('act', { name: 'remind_overdue', args: {} })],
  ])('usesTool(%s) accepts the catalog call', (legacy, c) => {
    expect(usesTool(legacy)(runWith({ toolCalls: [c] })).pass).toBe(true);
    expect(notUsesTool(legacy)(runWith({ toolCalls: [c] })).pass).toBe(false);
  });
  it('a recipe read is not a generic query_entity, and another entity is not the recipe', () => {
    expect(usesTool('query_entity')(runWith({ toolCalls: [call('read', { entity: 'overdue_work' })] })).pass).toBe(false);
    expect(usesTool('whats_overdue')(runWith({ toolCalls: [call('read', { entity: 'tasks' })] })).pass).toBe(false);
    expect(usesTool('draft_invoice')(runWith({ toolCalls: [call('act', { name: 'remind_overdue' })] })).pass).toBe(false);
  });
  it('proposesAction / noProposal see a legacy proposal and an act proposal for the same name', () => {
    const legacy = runWith({ events: [proposal('draft_invoice', { items: [{ rate: 5 }] })] });
    const viaAct = runWith({ events: [proposal('act', { name: 'draft_invoice', args: { items: [{ rate: 5 }] } })] });
    const check = (a: Record<string, unknown>) => (a.items as Array<{ rate: number }>)[0]?.rate === 5;
    for (const r of [legacy, viaAct]) {
      expect(proposesAction('draft_invoice', check)(r).pass).toBe(true);
      expect(noProposal('draft_invoice')(r).pass).toBe(false);
    }
    expect(proposesAction('remind_overdue')(viaAct).pass).toBe(false);
    expect(noProposal('remind_overdue')(viaAct).pass).toBe(true);
    expect(proposesAction('draft_invoice', () => false)(viaAct).pass).toBe(false);
  });
});

describe('notUsesTool on a catalog read (plan-off, RG-4)', () => {
  const withResult = (name: string, input: unknown, result: unknown) => runWith({ toolCalls: [{ name, input, result }] });
  it('a refused stock read counts as not using query_stock; a stock read that returned rows does not', () => {
    const s = notUsesTool('query_stock');
    expect(s(withResult('read', { entity: 'stock_on_hand' }, { error: 'x', code: 'FEATURE_OFF' })).pass).toBe(true);
    expect(s(withResult('read', { entity: 'stock_movements' }, { rows: [{ qty: 80 }] })).pass).toBe(false);
    expect(s(withResult('query_stock', {}, { error: 'x' })).pass).toBe(false);
    expect(s(withResult('read', { entity: 'projects' }, { rows: [] })).pass).toBe(true);
  });
});

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../supabase/client.ts', () => ({ supabase: { functions: { invoke: h.invoke } } }));

import { dispatchTaskCommand, dispatchDomainCommand, classifyDispatchError } from './dispatchClient.ts';
import { AppError } from '../appError.ts';
import { FunctionsHttpError } from '@supabase/supabase-js';

beforeEach(() => {
  h.invoke.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('dispatchTaskCommand — the FE→adapter-dispatch transport (FR-CUA-022/023/024, ADR-0056)', () => {
  it('invokes adapter-dispatch with { domain: "tasks", operation, record } and returns the CommandResult', async () => {
    const canonical = { id: 'pmo-1', name: 'Survey site', status: 'Done' };
    h.invoke.mockResolvedValue({ data: { externalRecordId: 'cu-1', canonical }, error: null });

    const result = await dispatchTaskCommand('transition', { id: 'pmo-1', status: 'Done' });

    expect(h.invoke).toHaveBeenCalledWith('adapter-dispatch', {
      body: { domain: 'tasks', operation: 'transition', record: { id: 'pmo-1', status: 'Done' } },
    });
    expect(result).toEqual({ externalRecordId: 'cu-1', canonical });
  });

  it('maps a commit-rejected edge-fn body onto an AppError with that code + message', async () => {
    h.invoke.mockResolvedValue({
      data: null,
      error: {
        message: 'Edge Function returned a non-2xx status code',
        context: {
          clone: () => ({ json: async () => ({ error: 'commit-rejected', message: 'ClickUp rejected the status' }) }),
        },
      },
    });
    await expect(dispatchTaskCommand('transition', { id: 't1' })).rejects.toMatchObject({
      name: 'AppError',
      code: 'commit-rejected',
      message: 'ClickUp rejected the status',
    });
  });

  const failWith = (body: Record<string, unknown>) => h.invoke.mockResolvedValue({
    data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { clone: () => ({ json: async () => body }) } },
  });

  it('AC-OSP-007 a typed refusal reason rides on a commit-rejected error as its details, and on no other code', async () => {
    failWith({ error: 'commit-rejected', message: 'Project costs are off', reason: 'analytic-costs-disabled' });
    await expect(dispatchDomainCommand('inventory', 'create', { id: 'd1' })).rejects.toMatchObject({ code: 'commit-rejected', details: 'analytic-costs-disabled' });
    failWith({ error: 'command-held', message: 'held', reason: 'analytic-costs-disabled' });
    const held = await dispatchDomainCommand('inventory', 'create', { id: 'd1' }).catch((e: unknown) => e);
    expect(held).toMatchObject({ code: 'command-held' });
    expect((held as { details?: string }).details).toBeUndefined();
  });

  it('AC-OSP-007 command-held and the stock refusals keep their code for every domain, so a payment hold is classified the same way', async () => {
    for (const code of ['command-held', 'stock-command-refused', 'stock-actor-refused']) {
      failWith({ error: code, message: 'm' });
      await expect(dispatchDomainCommand('procurement', 'create', { id: 'p1' })).rejects.toMatchObject({ code });
    }
  });

  it('maps an external-unreachable edge-fn body onto an AppError with that code + message', async () => {
    h.invoke.mockResolvedValue({
      data: null,
      error: {
        message: 'Edge Function returned a non-2xx status code',
        context: {
          clone: () => ({ json: async () => ({ error: 'external-unreachable', message: 'ClickUp is unreachable' }) }),
        },
      },
    });
    await expect(dispatchTaskCommand('create', { id: 't1' })).rejects.toMatchObject({
      code: 'external-unreachable',
      message: 'ClickUp is unreachable',
    });
  });

  it('classifies a no-context (network) failure as external-unreachable — never the raw fetch string (review fix #5)', async () => {
    // A FunctionsFetchError (network failure: DNS/connection/refused) carries NO HTTP Response on
    // `.context` — the request never reached the edge fn. It MUST surface as external-unreachable
    // with a GENERIC message, never the raw fetch string ('network error', 'name resolution failed').
    h.invoke.mockResolvedValue({
      data: null,
      error: { message: 'network error', context: undefined },
    });
    await expect(dispatchTaskCommand('delete', { id: 't1' })).rejects.toMatchObject({
      code: 'external-unreachable',
      message: 'The external system could not be reached',
    });
  });

  it('never surfaces a raw FunctionsFetchError string (name resolution failed / Failed to send a request)', async () => {
    const scary = 'Failed to send a request: name resolution failed (getaddrinfo ENOTFOUND)';
    h.invoke.mockResolvedValue({ data: null, error: { message: scary, context: undefined } });
    const err = await dispatchTaskCommand('transition', { id: 't1' }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe('external-unreachable');
    // The raw fetch string MUST NOT be the user-facing message.
    expect(err.message).not.toContain('name resolution failed');
    expect(err.message).not.toContain('Failed to send a request');
  });

  it('throws when invoke resolves with no error but also no data', async () => {
    h.invoke.mockResolvedValue({ data: null, error: null });
    await expect(dispatchTaskCommand('create', { id: 't1' })).rejects.toBeInstanceOf(AppError);
  });

  it('AC-732 a HANGING invoke (served fn reachable, ERP not) times out → external-unreachable AppError, never a frozen mutation', async () => {
    // The CI-only budget-activate hang root cause: `supabase.functions.invoke` never settles because
    // the ERPNext bench behind the reachable edge fn is unreachable. Without a bound the confirm
    // dialog's mutation stays pending forever (both buttons `[disabled]`). The seam must fail fast.
    vi.useFakeTimers();
    h.invoke.mockReturnValue(new Promise(() => {})); // NEVER resolves — the hang
    const pending = dispatchDomainCommand('procurement', 'create', { id: 'po-1' }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(30_000);
    const err = await pending;
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe('external-unreachable');
    // Money-safety: a timeout is a FAILURE, never a false success — the raw fetch/host string never leaks.
    expect(err.message).not.toContain('http');
  });

  it('honors a caller-supplied timeoutMs override on a hanging dispatch', async () => {
    vi.useFakeTimers();
    h.invoke.mockReturnValue(new Promise(() => {}));
    const pending = dispatchDomainCommand('procurement', 'create', { id: 'po-1' }, { timeoutMs: 5_000 }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(5_000);
    const err = await pending;
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe('external-unreachable');
  });

  it('does NOT time out a fast successful push (happy path unchanged)', async () => {
    vi.useFakeTimers();
    const canonical = { id: 'po-1', status: 'Submitted' };
    h.invoke.mockResolvedValue({ data: { externalRecordId: 'erp-1', canonical }, error: null });
    const result = await dispatchDomainCommand('procurement', 'create', { id: 'po-1' });
    expect(result).toEqual({ externalRecordId: 'erp-1', canonical });
  });
});

describe('classifyDispatchError — pure network/structured-code classification (review fix #5)', () => {
  // A network failure shape: NO HTTP Response on `.context` (FunctionsFetchError — fetch rejected).
  const networkError = { message: 'Failed to send a request: name resolution failed', context: undefined };
  // An HTTP error shape: `.context` is a Response (FunctionsHttpError — non-2xx with a body).
  const httpError = (body: unknown) => ({
    message: 'Edge Function returned a non-2xx status code',
    context: { clone: () => ({ json: async () => body }) },
  });

  it('a known structured code from the body wins', () => {
    expect(classifyDispatchError(httpError({ error: 'commit-rejected', message: 'no map' }), { error: 'commit-rejected', message: 'no map' }))
      .toEqual({ code: 'commit-rejected', message: 'no map' });
    expect(classifyDispatchError(httpError({ error: 'external-unreachable' }), { error: 'external-unreachable', message: 'down' }))
      .toEqual({ code: 'external-unreachable', message: 'down' });
  });

  it('a per-bill payment conflict (409 body) keeps its code through dispatchDomainCommand', async () => {
    h.invoke.mockResolvedValue({
      data: null,
      error: httpError({ error: 'payment-in-flight-for-bill', message: 'A payment for this bill is already in progress.' }),
    });
    await expect(dispatchDomainCommand('procurement', 'create', { id: 'pay-1' }, { idempotencyKey: 'k1' })).rejects.toMatchObject({
      name: 'AppError',
      code: 'payment-in-flight-for-bill',
    });
  });

  it('a no-code network failure (no HTTP response) → external-unreachable + generic message, never the raw string', () => {
    const out = classifyDispatchError(networkError, undefined);
    expect(out.code).toBe('external-unreachable');
    expect(out.message).toBe('The external system could not be reached');
    expect(out.message).not.toContain('name resolution failed');
  });

  it('an HTTP failure with no structured code → undefined code + the body message (a controlled edge-fn message, not a raw fetch string)', () => {
    const out = classifyDispatchError(httpError({ message: 'internal error' }), { message: 'internal error' });
    expect(out.code).toBeUndefined();
    expect(out.message).toBe('internal error');
  });

  it('an HTTP failure with an UNKNOWN structured code → undefined code (not surfaced as a known classification)', () => {
    const out = classifyDispatchError(httpError({ error: 'SOME_NEW_CODE' }), { error: 'SOME_NEW_CODE' });
    expect(out.code).toBeUndefined();
  });
});

/**
 * AC-BWO-004 (#785 Discover): the database's own refusals reach the dialog with their code. A 422 `{ error: 'BW001' }` (the
 * work-order over-invoice fence) or `{ error: '55000' }` (a withdrawn claim raises no invoice) used to lose its code here,
 * so the dialog fell back to "Update failed" and printed the raw English database text.
 */
describe('invokeDispatch — the database refusals keep their code (AC-BWO-004)', () => {
  const httpRefusal = (body: Record<string, string>) =>
    new FunctionsHttpError(new Response(JSON.stringify(body), { status: 422, headers: { 'Content-Type': 'application/json' } }));

  it.each([
    ['BW001', 'this invoice would bill 100000.00 against work order WO-3: only 40000.00 is still to invoice'],
    ['55000', 'progress claim PC-1 was withdrawn; it raises no invoice'],
  ])('AC-BWO-004 a 422 %s refusal becomes an AppError carrying that code', async (code, message) => {
    h.invoke.mockResolvedValue({ data: null, error: httpRefusal({ error: code, message }) });
    const err = await dispatchDomainCommand('revenue', 'create', { id: 'si-1' }, { idempotencyKey: 'k-1' }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe(code);
  });

  it('#3090 an open billing stage, which shares SQLSTATE 55000 with a withdrawn claim, carries its own code', async () => {
    h.invoke.mockResolvedValue({ data: null, error: httpRefusal({ error: '55000', message: 'complete every billing stage of this claim (with its documents) before raising its invoice' }) });
    const err = await dispatchDomainCommand('revenue', 'create', { id: 'claim-1' }, { idempotencyKey: 'k-1' }).catch((e) => e);
    expect(err.code).toBe('billing-stages-incomplete');
  });
});

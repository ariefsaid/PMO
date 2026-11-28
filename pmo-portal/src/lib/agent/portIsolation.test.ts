/**
 * AC-AR-011: no module outside src/lib/agent/runtime/ imports a concrete adapter.
 * NFR-AR-SEC-007: port isolation — callers depend only on port.ts, not adapters.
 */
import { it, expect } from 'vitest';
import { runNegativeGrep } from './testGrep';

it('AC-AR-011 no module outside src/lib/agent/runtime/ imports a concrete adapter (pmoNativeRuntime)', () => {
  // Exclude runtime/ itself (that's where the adapter lives) and the contract test
  // (which is the designated exerciser of the adapter under test).
  const hits = runNegativeGrep(String.raw`from ['"].*pmoNativeRuntime`, {
    cwd: process.cwd(),
    excludeDirs: ['runtime'],
    excludeGlobs: ['portIsolation.test.ts', 'port.contract.test.ts', 'pmoNativeRuntime.test.ts'],
  });
  expect(hits.trim()).toBe('');
});

it('AC-MC-017 DeputyContext gains no modelClient member under the ModelClient rename', () => {
  // Type-level assertion: DeputyContext (runtime/port.ts) must have exactly its
  // documented members. This mirrors the ADR-0041 invariant this file already
  // exists to protect, now re-asserted for the renamed anthropic->modelClient seam.
  // Plans S4 (FR-PLN-008) added `featureSwitches` — the caller org's resolved plan switches, read once
  // per request — as a documented, optional-by-type member; nothing else may appear.
  // Assistant catalog S2 (FR-ACG-054) added `language` — the validated app language (`'en' | 'id'`).
  // Assistant catalog S4 added `approvalId` — the approval reference `act` hands to a target that takes a client request id.
  type Keys = keyof import('./runtime/port').DeputyContext;
  const allowedKeys: Record<Keys, true> = {
    jwt: true, userId: true, orgId: true, supabase: true, role: true, featureSwitches: true, language: true, approvalId: true,
  };
  // If DeputyContext ever gains a `modelClient` (or any other) member, this object
  // literal fails to typecheck (excess/missing property) — a compile-time proof,
  // not just a runtime grep.
  expect(Object.keys(allowedKeys)).toEqual(['jwt', 'userId', 'orgId', 'supabase', 'role', 'featureSwitches', 'language', 'approvalId']);
});

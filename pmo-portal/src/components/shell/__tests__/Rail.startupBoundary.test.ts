/**
 * Startup boundary (#3534). The rail reads two on/off switches, leave and safety. It must load only the leaf modules
 * that hold those reads. Importing the full leave or safety hook modules pulls the approvals inbox into the startup graph.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as leaveHooks from '@/src/hooks/useLeave';
import * as leaveEnabled from '@/src/hooks/useLeaveEnabled';
import * as safetyHooks from '@/src/hooks/useSafetyDays';
import * as safetyMenu from '@/src/hooks/useSafetyMenuOn';

const SRC = resolve(__dirname, '../../..');
const specifiers = (rel: string) => {
  const source = readFileSync(resolve(SRC, rel), 'utf8');
  return [...source.matchAll(/^\s*(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]/gm)].map((m) => m[1]);
};
const FULL_MODULES = ['@/src/hooks/useLeave', '@/src/hooks/useSafetyDays', '@/src/hooks/useApprovalsInbox'];

describe('rail startup boundary (#3534)', () => {
  it('Rail reads the leave and safety switches from their leaf modules only', () => {
    const rail = specifiers('components/shell/Rail.tsx');
    for (const full of FULL_MODULES) expect(rail).not.toContain(full);
    expect(rail).toContain('@/src/hooks/useLeaveEnabled');
    expect(rail).toContain('@/src/hooks/useSafetyMenuOn');
  });

  it('the leaf modules import no full leave, safety or approvals inbox module', () => {
    for (const leaf of ['hooks/useLeaveEnabled.ts', 'hooks/useSafetyMenuOn.ts']) {
      for (const full of FULL_MODULES) expect(specifiers(leaf)).not.toContain(full);
    }
  });

  it('the rail approval hooks read the inbox through its query helper module, not the inbox module (#3534)', () => {
    const waiting = specifiers('hooks/useWaitingDecisions.ts');
    expect(waiting).not.toContain('./useApprovalsInbox');
    expect(waiting).not.toContain('@/src/hooks/useApprovalsInbox');
    expect(waiting).toContain('@/src/hooks/inboxQueryFn');
  });

  it('keeps the inbox provider and leave requests off other list routes (#3534)', () => {
    for (const list of ['Revenue', 'Leave', 'WorkOrderAcceptances', 'MaterialRequests',
      'MedicalRelease', 'Procurements', 'Imprest', 'TimesheetApproval', 'ExpenseClaims']) {
      const imports = specifiers(`hooks/use${list}.ts`);
      expect(imports, list).not.toContain('./useApprovalsInbox');
      expect(imports, list).toContain('./inboxQueryFn');
    }
    expect(specifiers('lib/approvals/inboxMappers.ts')).not.toContain('./leaveInboxMapper');
  });

  it('the leave settings read sits in leaf modules that load no leave request code (#3534)', () => {
    const enabled = specifiers('hooks/useLeaveEnabled.ts');
    expect(enabled).not.toContain('@/src/lib/repositories/leave');
    expect(enabled).toContain('@/src/lib/repositories/leaveSettings');
    expect(specifiers('lib/repositories/leaveSettings.ts')).not.toContain('@/src/lib/db/leave');
    expect(specifiers('lib/db/leaveSettings.ts')).not.toContain('@/src/lib/db/leave');
  });

  it('the rail approval mappers load no leave request module (#3534)', () => {
    expect(specifiers('lib/approvals/inboxShellMappers.ts')).not.toContain('@/src/lib/db/leave');
  });

  it('the full modules keep their original exports, now the leaf functions', () => {
    expect(leaveHooks.useLeaveEnabled).toBe(leaveEnabled.useLeaveEnabled);
    expect(leaveHooks.useLeaveSettings).toBe(leaveEnabled.useLeaveSettings);
    expect(safetyHooks.useSafetyMenuOn).toBe(safetyMenu.useSafetyMenuOn);
  });
});

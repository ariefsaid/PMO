/**
 * #2794: while an Admin views as a job role, the app's shared query client refuses every mutation before it is sent.
 * It backs the hidden buttons (`usePermission`) for a screen that asks the real role directly. The refusal carries the
 * database's own "not permitted" code, so each screen shows the message it already has. The database stays the authority.
 */
let viewOnly = false;

export const viewOnlyGate = {
  set(on: boolean): void { viewOnly = on; },
  assertMayWrite(): void {
    if (viewOnly) throw Object.assign(new Error('View as is view-only'), { code: '42501' });
  },
};

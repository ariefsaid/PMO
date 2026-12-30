import React from 'react';
import { BackBar } from '@/src/components/shell/BackBar';
import { PageHeader } from './PageHeader';

export interface CreateShellProps {
  /** The parent the back link names, e.g. "Projects". */
  backLabel: string;
  /** Leaves the screen. The page passes it through its own unsaved-changes guard. */
  onBack: () => void;
  /** The page title. Omit it on a step that carries its own heading. */
  title?: string;
  /** The one optional action at the right of the title. */
  action?: React.ReactNode;
  /** Notices, then the white panels, then the `FormBar`. */
  children: React.ReactNode;
}

/**
 * The frame of a create screen: the back link (narrow screens only; the top-bar breadcrumb is the way back on a
 * desktop), the title row, then the panels, in one centred column. `data-page-back` tells the top bar to hide its parent
 * link where the back link shows. The action is taller than the title, so it hangs over the title row and the title does not move.
 */
export const CreateShell: React.FC<CreateShellProps> = ({ backLabel, onBack, title, action, children }) => (
  <div data-testid="create-shell" data-page-back className="mx-auto w-full max-w-[880px] pb-24 sm:pb-0">
    <BackBar label={backLabel} onBack={onBack} phoneOnly />
    {title && <PageHeader title={title} action={action && <div className="-my-2">{action}</div>} actionBesideOnPhone />}
    {children}
  </div>
);

CreateShell.displayName = 'CreateShell';

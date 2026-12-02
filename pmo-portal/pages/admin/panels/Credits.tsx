import React from 'react';
import AdministrationCredits from '../../AdministrationCredits';
import type { PanelProps } from './types';

/** Administration › Credits. Its own chunk (#3243). The credits page renders its own section heading. */
export default function CreditsPanel({ isOperator, orgId }: PanelProps) {
  return (
    <div data-testid="administration-panel-credits" className="min-w-0">
      <AdministrationCredits isOperator={isOperator} orgId={orgId} />
    </div>
  );
}

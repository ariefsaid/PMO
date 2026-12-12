import React from 'react';
import CostAttribution from '../CostAttribution';
import LabourCostSettings from '../LabourCostSettings';

/** Administration › Cost attribution. Its own chunk (#3243). The attribution page renders its own section heading. */
export default function CostAttributionPanel() {
  return (
    <div data-testid="administration-panel-cost-attribution" className="min-w-0">
      <CostAttribution />
      <div className="mt-6 border-t border-border pt-6"><LabourCostSettings showReadOnlyNotice={false} /></div>
    </div>
  );
}

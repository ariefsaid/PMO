import React from 'react';
import { SectionName } from '@/src/components/admin/SectionName';
import AdministrationFeatures from '../../AdministrationFeatures';
import type { PanelProps } from './types';

/** Administration › Features (Operator only). Its own chunk (#3243). */
export default function FeaturesPanel({ label, isOperator, orgId }: PanelProps) {
  return (
    <div data-testid="administration-panel-features" className="min-w-0">
      <SectionName name={label('features')} />
      <AdministrationFeatures isOperator={isOperator} orgId={orgId} />
    </div>
  );
}

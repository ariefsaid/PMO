import React from 'react';
import { SectionName } from '@/src/components/admin/SectionName';
import AdministrationTerminology from '../../AdministrationTerminology';
import type { PanelProps } from './types';

/** Administration › Terminology. Its own chunk (#3243). */
export default function TerminologyPanel({ label }: PanelProps) {
  return (
    <div data-testid="administration-panel-terminology" className="min-w-0">
      <SectionName name={label('terminology')} />
      <AdministrationTerminology />
    </div>
  );
}

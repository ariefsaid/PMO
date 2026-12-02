import React from 'react';
import { SectionName } from '@/src/components/admin/SectionName';
import AdministrationDocumentCategories from '../../AdministrationDocumentCategories';
import type { PanelProps } from './types';

/** Administration › Document categories. Its own chunk (#3243). */
export default function DocumentCategoriesPanel({ label }: PanelProps) {
  return (
    <div data-testid="administration-panel-document-categories-section" className="min-w-0">
      <SectionName name={label('document-categories')} />
      <AdministrationDocumentCategories />
    </div>
  );
}

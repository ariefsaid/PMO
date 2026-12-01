import React from 'react';
import { SectionName } from '@/src/components/admin/SectionName';
import DocumentTypes from '../DocumentTypes';
import type { PanelProps } from './types';

/** Administration › Document types. Its own chunk (#3243). */
export default function DocumentTypesPanel({ label }: PanelProps) {
  return <div data-testid="administration-panel-document-types"><SectionName name={label('document-types')} /><DocumentTypes /></div>;
}

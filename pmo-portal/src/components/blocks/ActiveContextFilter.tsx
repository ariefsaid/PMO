import React from 'react';
import { Button } from '@/src/components/blocks/ActionButton';

/** A contextual filter with its current value and a clear action. */
export const ActiveContextFilter: React.FC<{
  label: React.ReactNode;
  value: React.ReactNode;
  clearLabel: React.ReactNode;
  onClear: () => void;
  'data-testid'?: string;
}> = ({ label, value, clearLabel, onClear, 'data-testid': testId }) => (
  <div data-testid={testId} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5">
    <span role="status" className="min-w-0 break-words text-sm">{label}: <span className="font-medium">{value}</span></span>
    <Button type="button" variant="ghost" size="sm" onClick={onClear}>{clearLabel}</Button>
  </div>
);

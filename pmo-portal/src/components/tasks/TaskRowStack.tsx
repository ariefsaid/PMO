import React from 'react';

/**
 * A task row folded for a phone: the name on top, the row's other cells on one wrapping line under it,
 * started where the name starts (its tree indent).
 */
export const TaskRowStack: React.FC<{ name: React.ReactNode; indent: number; children: React.ReactNode }> = ({ name, indent, children }) => (
  <div className="flex min-w-0 flex-col gap-1 py-1">
    {name}
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs" style={{ paddingInlineStart: indent }}>
      {children}
    </div>
  </div>
);

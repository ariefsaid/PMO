import React from 'react';

/**
 * A task row folded for a phone: the name on top, the row's other cells on one wrapping line under it,
 * started where the name starts (its tree indent). `note` sits beside the name, such as the days from the plan.
 */
export const TaskRowStack: React.FC<{ name: React.ReactNode; note?: React.ReactNode; indent: number; children: React.ReactNode }> = ({ name, note, indent, children }) => (
  <div className="flex min-w-0 flex-col gap-1 py-1">
    {note ? <div className="flex min-w-0 items-center gap-2"><div className="min-w-0 flex-1">{name}</div><span className="shrink-0 text-xs">{note}</span></div> : name}
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs" style={{ paddingInlineStart: indent }}>
      {children}
    </div>
  </div>
);

import React from 'react';

/** The second line of a record header: its parts joined by the same " · " on every page. Empty parts are left out. */
export function metaLine(parts: Array<React.ReactNode | null | undefined | false>, testId?: string): React.ReactNode {
  const shown = parts.filter((part): part is React.ReactNode => part !== null && part !== undefined && part !== false && part !== '');
  if (shown.length === 0) return undefined;
  return (
    <span data-testid={testId} className="flex flex-wrap items-center gap-y-1">
      {shown.map((part, index) => (
        <React.Fragment key={index}>
          {index > 0 && <span aria-hidden="true" className="px-1.5">·</span>}
          {part}
        </React.Fragment>
      ))}
    </span>
  );
}

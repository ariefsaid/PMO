import React from 'react';
import type { HighlightPart } from '@/src/hooks/useLocalSearch';

/** Text with the parts a search matched marked: the parts come from `splitHighlight` in `src/hooks/useLocalSearch.ts`. */
export const Marked: React.FC<{ parts: HighlightPart[] }> = ({ parts }) => (
  <>{parts.map((part, index) => (part.hit
    ? <mark key={index} className="rounded-sm bg-warning/15 text-inherit">{part.text}</mark>
    : <React.Fragment key={index}>{part.text}</React.Fragment>))}</>
);

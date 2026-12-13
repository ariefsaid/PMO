import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EvidenceFrame, InlinePreviewPanel } from './InlinePreviewPanel';

describe('InlinePreviewPanel', () => {
  it('retains the named preview and its action', () => {
    render(<InlinePreviewPanel id="preview" role="region" aria-label="Purchase preview"><button>Open purchase</button></InlinePreviewPanel>);
    const preview = screen.getByRole('region', { name: 'Purchase preview' });
    expect(preview).toHaveAttribute('id', 'preview');
    expect(preview).toContainElement(screen.getByRole('button', { name: 'Open purchase' }));
  });

  it('retains the semantics of fact groups and evidence list items', () => {
    render(<><dl><EvidenceFrame><dt>Customer</dt><dd>Acme</dd></EvidenceFrame></dl><ul><EvidenceFrame as="li"><button>Review line</button></EvidenceFrame></ul></>);
    expect(screen.getByText('Customer').parentElement?.tagName).toBe('DIV');
    expect(screen.getByRole('listitem')).toContainElement(screen.getByRole('button', { name: 'Review line' }));
  });
});

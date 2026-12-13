import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { InlinePreviewPanel } from './InlinePreviewPanel';

describe('InlinePreviewPanel', () => {
  it('retains the named preview and its action', () => {
    render(<InlinePreviewPanel id="preview" role="region" aria-label="Purchase preview"><button>Open purchase</button></InlinePreviewPanel>);
    const preview = screen.getByRole('region', { name: 'Purchase preview' });
    expect(preview).toHaveAttribute('id', 'preview');
    expect(preview).toContainElement(screen.getByRole('button', { name: 'Open purchase' }));
  });
});

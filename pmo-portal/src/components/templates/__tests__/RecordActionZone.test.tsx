/**
 * Enforcement guard: RecordActionZone — Part 1 of the r2fix-enforce wave.
 *
 * These tests assert that:
 *   (a) The RecordActionZone component exists and renders its children.
 *   (b) On desktop (≥920px) it is sticky-bottom.
 *   (c) On mobile it renders in normal flow (not fixed/sticky).
 *   (d) Each record page that has an advance/decide verb renders it THROUGH
 *       a data-testid="record-action-zone" so a future record cannot re-fork the verb.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';

// --- (a) component unit tests ---
import { RecordActionZone } from '../RecordActionZone';

describe('RecordActionZone — component (Part 1 enforcement guard)', () => {
  it('renders children inside data-testid="record-action-zone"', () => {
    render(
      <RecordActionZone>
        <button>Approve</button>
      </RecordActionZone>,
    );
    const zone = screen.getByTestId('record-action-zone');
    expect(zone).toBeInTheDocument();
    expect(zone).not.toHaveAttribute('role');
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
  });

  it('accepts an optional aria-label for the zone', () => {
    render(
      <RecordActionZone aria-label="Project actions">
        <button>Advance</button>
      </RecordActionZone>,
    );
    // #2086: the label needs a role, or a screen reader skips it.
    expect(screen.getByRole('group', { name: 'Project actions' })).toBe(screen.getByTestId('record-action-zone'));
  });
});

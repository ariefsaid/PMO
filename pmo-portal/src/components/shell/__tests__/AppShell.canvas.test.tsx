import React from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { it, expect } from 'vitest';
import { AppShell } from '../AppShell';

// The page behind cards is the warm grey canvas; cards and panels are white on it (HV #3579).
it('paints the main page area with the canvas token, not the panel token', () => {
  const { container } = render(
    <MemoryRouter><AppShell rail={<a href="/p">P</a>} header={null} railOpen={false} onCloseRail={() => {}}>Content</AppShell></MemoryRouter>,
  );
  const main = container.querySelector('main')!;
  expect(main.className).toContain('bg-[hsl(var(--surface-canvas))]');
  expect(main.className).not.toContain('--surface-panel');
});

/** #3041: the palette code loads when first reached for. Only the search button warms it; nothing global does. */
import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', role: 'Engineer', email: 'a@b.c', full_name: 'A B' }, signOut: vi.fn() }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: 'Engineer', canImpersonate: false, viewAs: () => {} }) }));
vi.mock('@/src/components/shell/NotificationBell', () => ({ NotificationBell: () => null }));
vi.mock('@/src/lib/features', () => ({ isFeatureEnabled: () => false }));

import { ContextBar } from '@/src/components/shell/ContextBar';

const renderBar = (warm: () => void, open: () => void) => render(<MemoryRouter><ContextBar breadcrumb={[]} onOpenPalette={open} onWarmPalette={warm} /></MemoryRouter>);

describe('palette warm-up', () => {
  it('stays cold on render, warms on hover or focus of the search button, and opens on press', async () => {
    const warm = vi.fn(); const open = vi.fn();
    renderBar(warm, open);
    expect(warm).not.toHaveBeenCalled();
    const button = screen.getByRole('button', { name: /open command palette/i });
    await userEvent.hover(button);
    expect(warm).toHaveBeenCalled();
    warm.mockClear();
    button.blur();
    button.focus();
    expect(warm).toHaveBeenCalled();
    await userEvent.click(button);
    expect(open).toHaveBeenCalledOnce();
  });

  it('the shell registers no global pointer, key or timer prefetch for the palette', () => {
    const app = readFileSync('App.tsx', 'utf8');
    expect(app).not.toMatch(/PalettePrefetch|PALETTE_PRESENCE_EVENTS|PALETTE_PREFETCH_QUIET_MS/);
    expect(app).toMatch(/onWarmPalette=\{warmPalette\}/);
  });
});

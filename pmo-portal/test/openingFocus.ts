import { expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';

/**
 * A pop-up moves focus to its first field one frame after it opens. A test that presses before that frame
 * sees the opening focus arrive after the focus it checks for. Wait for it first, as a person always does.
 */
export async function openingFocusDone(): Promise<void> {
  await waitFor(() => expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement));
}

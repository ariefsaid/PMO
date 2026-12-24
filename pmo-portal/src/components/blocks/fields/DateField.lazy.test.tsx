/**
 * DateField loads the calendar only when its popover opens: no static import of the calendar, and a
 * fixed-size placeholder while the calendar file loads.
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DateField } from './DateField';

// The calendar file never finishes loading here, so the placeholder stays on screen.
vi.mock('./DateFieldCalendar', () => new Promise(() => {}));

describe('DateField calendar loading', () => {
  it('does not import the calendar or react-day-picker statically', () => {
    const source = readFileSync(join(process.cwd(), 'src/components/blocks/fields/DateField.tsx'), 'utf8');
    expect(source).not.toMatch(/from\s+['"][^'"]*shadcn\/calendar['"]/);
    expect(source).not.toMatch(/from\s+['"]react-day-picker['"]/);
    expect(source).toMatch(/import\(['"]\.\/DateFieldCalendar['"]\)/);
  });

  it('shows a fixed-size placeholder while the calendar loads', async () => {
    const user = userEvent.setup();
    render(<DateField label="Date" value="2026-11-16" onChange={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Open calendar' }));
    const placeholder = await screen.findByTestId('date-field-calendar-loading');
    expect(placeholder.className).toMatch(/\bh-\[/);
    expect(placeholder.className).toMatch(/\bw-\[/);
  });
});

/**
 * Icon has a default 1em size so classless usages never balloon (timesheet toolbar regression, 2026-06-14)
 *
 * Root cause: <svg> had no default width/height, so classless <Icon> rendered
 * at ~77px (SVG user-agent default). Fixed via presentational attributes
 * width="1em" height="1em" — a Tailwind class always wins over a presentation
 * attribute, so explicit className / width / height props cleanly override.
 */
import { render } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { Icon, registerIconPaths } from '..';
import { ICON_NAMES, ICON_PATHS } from '../iconPaths';

describe('Icon', () => {

  it('UIP-001: every compatibility and semantic key renders a named 24px stroke-2 icon', () => {
    const compatibilityKeys = [
      'grid', 'pipe', 'cart', 'folder', 'clock', 'doc', 'x', 'plus', 'help', 'up', 'arrow-up', 'down',
      'check', 'lock', 'alert', 'inbox', 'refresh', 'back', 'chev', 'cal', 'dollar', 'table',
      'cols', 'cards', 'export', 'search', 'bell', 'admin', 'pencil', 'trash', 'upload', 'file',
      'download', 'eye', 'eye-off', 'message', 'sun', 'moon', 'plug', 'info',
    ];
    expect(compatibilityKeys.every((name) => ICON_NAMES.includes(name as (typeof ICON_NAMES)[number]))).toBe(true);
    registerIconPaths(ICON_PATHS); // the route table registers the full set before pages render (#3617)
    const { container } = render(
      <>{ICON_NAMES.map((name) => <Icon key={name} name={name} data-icon={name} />)}</>,
    );
    const icons = [...container.querySelectorAll('svg[data-icon]')];
    expect(icons).toHaveLength(ICON_NAMES.length);
    for (const icon of icons) {
      expect(icon).toHaveAttribute('viewBox', '0 0 24 24');
      expect(icon).toHaveAttribute('stroke', 'currentColor');
      expect(icon).toHaveAttribute('stroke-width', '2');
      expect(icon).toHaveAttribute('stroke-linecap', 'round');
      expect(icon).toHaveAttribute('stroke-linejoin', 'round');
      expect(icon).toHaveAttribute('aria-hidden', 'true');
      expect(icon.children.length).toBeGreaterThan(0);
    }
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { LeadsInPipelineHint } from './LeadsInPipelineHint';

const h = vi.hoisted(() => ({ on: true, role: 'Project Manager' }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => h.on }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));
const show = () => render(<MemoryRouter><LeadsInPipelineHint /></MemoryRouter>);

describe('LeadsInPipelineHint (QA PMO-010)', () => {
  beforeEach(() => { h.on = true; h.role = 'Project Manager'; });
  it('links a person who may open Sales Pipeline to it', () => {
    show();
    expect(screen.getByRole('link', { name: 'Sales Pipeline' })).toHaveAttribute('href', '/sales');
  });
  it.each([['the module is off', false, 'Project Manager'], ['the role may not open it', true, 'Engineer']])('shows nothing when %s', (_n, on, role) => {
    h.on = on; h.role = role;
    const { container } = show();
    expect(container).toBeEmptyDOMElement();
  });
});

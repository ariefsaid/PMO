/**
 * Incident route gating in the REAL app router (AppRoutes), not a mirror harness.
 *
 * Exercises the actual <Route path="/incidents"> / <Route path="/incidents/:id">
 * wiring through <FeatureRoute feature="incidents">:
 *  - flag OFF (default) → both routes render the not-available state and neither
 *    hidden page renders. (S3/AC-PLN-008 replaced the redirect to "/" with that state:
 *    the goal oracle — a disabled page is never rendered — is unchanged.)
 *  - flag ON → the Incidents list / detail pages render.
 *
 * This is the codebase's first test that mounts the real AppRoutes, so it also
 * covers App.tsx's route declarations (previously unit-untested wiring).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import React from 'react';

// Mock the lazy pages on the exercised paths so no real page/provider tree loads:
//  - "/" (redirect target) → ExecutiveDashboard
//  - "/incidents" (flag-on) → Incidents list
//  - "/incidents/:id" (flag-on) → IncidentDetail
vi.mock('./pages/ExecutiveDashboard', () => ({
  default: () => <div data-testid="exec-dashboard">Dashboard</div>,
}));
vi.mock('./pages/Incidents', () => ({
  default: () => <div data-testid="incidents-page">Incidents</div>,
}));
vi.mock('./pages/IncidentDetail', () => ({
  default: () => <div data-testid="incident-detail-page">Incident Detail</div>,
}));

// S6 entitlement rewire: <FeatureRoute feature="incidents"> now resolves via useFeature() →
// useOrgFeatures() (which calls useAuth). Mock the org-features hook so the incidents
// entitlement is controllable without an AuthProvider/QueryClient.
const { featuresState } = vi.hoisted(() => ({
  featuresState: { value: { incidents: false } as Record<string, boolean | undefined> },
}));
vi.mock('@/src/hooks/useOrgFeatures', () => ({
  useOrgFeatures: () => ({ data: featuresState.value }),
}));

import { AppRoutes } from './appRoutes';

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );

afterEach(() => {
  featuresState.value = { incidents: false };
});

describe('AppRoutes — Incidents feature gate (real router)', () => {
  it('flag OFF: /incidents renders the not-available state, not the Incidents page', async () => {
    featuresState.value = { incidents: false };
    renderAt('/incidents');
    expect(await screen.findByTestId('feature-unavailable')).toBeInTheDocument();
    expect(screen.queryByTestId('incidents-page')).toBeNull();
    expect(screen.queryByTestId('exec-dashboard')).toBeNull();
  });

  it('flag OFF: /incidents/:id renders the not-available state, not the detail page', async () => {
    featuresState.value = { incidents: false };
    renderAt('/incidents/some-uuid');
    expect(await screen.findByTestId('feature-unavailable')).toBeInTheDocument();
    expect(screen.queryByTestId('incident-detail-page')).toBeNull();
  });

  it('flag ON: /incidents renders the Incidents page', async () => {
    featuresState.value = { incidents: true };
    renderAt('/incidents');
    expect(await screen.findByTestId('incidents-page')).toBeInTheDocument();
    expect(screen.queryByTestId('exec-dashboard')).toBeNull();
  });

  it('flag ON: /incidents/:id renders the Incident detail page', async () => {
    featuresState.value = { incidents: true };
    renderAt('/incidents/abc-123');
    expect(await screen.findByTestId('incident-detail-page')).toBeInTheDocument();
    expect(screen.queryByTestId('exec-dashboard')).toBeNull();
  });
});

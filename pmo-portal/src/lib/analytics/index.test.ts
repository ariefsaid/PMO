import { describe, expect, it, vi, beforeEach } from 'vitest';

// ── Mock analyticsClient.capture ─────────────────────────────────────────
const mockCapture = vi.hoisted(() => vi.fn());
const mockCaptureException = vi.hoisted(() => vi.fn());
const mockGroup = vi.hoisted(() => vi.fn());

vi.mock('./client', () => ({
  analyticsClient: { capture: mockCapture, captureException: mockCaptureException, group: mockGroup },
}));

// AnalyticsProvider re-export triggers React/router imports — mock it away.
vi.mock('./AnalyticsProvider', () => ({
  AnalyticsProvider: () => null,
}));

import {
  trackDemoPersonaSelected,
  trackAuthLoginSucceeded,
  trackAuthLoginFailed,
  trackAuthLogoutSucceeded,
  trackFormValidationFailed,
  trackSaveFailed,
  trackBulkImportFailed,
  trackEmptyStateSeen,
  trackReadRepeatHeld,
  trackSearchUsed,
  trackProjectDetailOpened,
  trackProcurementDetailOpened,
  trackProjectTabViewed,
  trackComingSoonClicked,
  trackFilterApplied,
  captureHandledError,
  trackOrgGroupPlan,
  ORG_GROUP_TYPE,
} from './index';

beforeEach(() => {
  mockCapture.mockClear();
  mockCaptureException.mockClear();
  mockGroup.mockClear();
});

describe('analytics facade helpers', () => {
  it('trackDemoPersonaSelected calls capture with event name and persona_role', () => {
    trackDemoPersonaSelected('Executive');
    expect(mockCapture).toHaveBeenCalledWith('demo_persona_selected', { persona_role: 'Executive' });
  });

  it('trackDemoPersonaSelected passes each valid persona label', () => {
    const labels = ['Executive', 'Project Manager', 'Finance', 'Engineer', 'Admin'] as const;
    for (const label of labels) {
      trackDemoPersonaSelected(label);
    }
    expect(mockCapture).toHaveBeenCalledTimes(5);
    const calls = mockCapture.mock.calls.map((c: unknown[]) => c[1] as Record<string, unknown>);
    expect(calls.map((p) => p.persona_role)).toEqual([
      'Executive', 'Project Manager', 'Finance', 'Engineer', 'Admin',
    ]);
  });

  it('trackAuthLoginSucceeded calls capture with event name and method', () => {
    trackAuthLoginSucceeded('password');
    expect(mockCapture).toHaveBeenCalledWith('auth_login_succeeded', { method: 'password' });
  });

  it('trackAuthLoginSucceeded accepts magic_link method', () => {
    trackAuthLoginSucceeded('magic_link');
    expect(mockCapture).toHaveBeenCalledWith('auth_login_succeeded', { method: 'magic_link' });
  });

  it('trackAuthLoginFailed calls capture with event name, method, and reason_code', () => {
    trackAuthLoginFailed('password', 'invalid_credentials');
    expect(mockCapture).toHaveBeenCalledWith('auth_login_failed', {
      method: 'password',
      reason_code: 'invalid_credentials',
    });
  });

  it('trackAuthLoginFailed accepts auth_error reason_code', () => {
    trackAuthLoginFailed('magic_link', 'auth_error');
    expect(mockCapture).toHaveBeenCalledWith('auth_login_failed', {
      method: 'magic_link',
      reason_code: 'auth_error',
    });
  });

  it('trackAuthLogoutSucceeded calls capture with the event name (role rides the super-property)', () => {
    trackAuthLogoutSucceeded();
    expect(mockCapture).toHaveBeenCalledWith('auth_logout_succeeded', {});
  });

  it('trackFormValidationFailed captures the same safe props the builder produces', () => {
    trackFormValidationFailed('company-form', 1, 'validation', 'companies');
    expect(mockCapture).toHaveBeenCalledWith('form_validation_failed', {
      form_id: 'company-form',
      field_count: 1,
      reason_code: 'validation',
      module: 'companies',
    });
  });

  it('drops caller-provided validation reasons', () => {
    trackFormValidationFailed('company-form', 1, 'required', 'companies');
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it('trackSaveFailed captures the same safe props the builder produces', () => {
    trackSaveFailed('permission_denied', 'update', 'network', 'companies');
    expect(mockCapture).toHaveBeenCalledWith('save_failed', {
      failure_class: 'permission_denied',
      operation: 'update',
      reason_code: 'network',
      module: 'companies',
    });
  });

  it('trackBulkImportFailed captures the same safe props the builder produces (2026-07-27 code-quality review #2)', () => {
    trackBulkImportFailed('companies', 'duplicate', 21);
    expect(mockCapture).toHaveBeenCalledWith('bulk_import_failed', {
      module: 'companies',
      failure_class: 'duplicate',
      failed_count: 21,
    });
  });

  it('trackReadRepeatHeld names the read only (#3314)', () => {
    trackReadRepeatHeld('org-lifecycle-state');
    expect(mockCapture).toHaveBeenCalledWith('read_repeat_held', { read_name: 'org-lifecycle-state' });
  });

  it('trackEmptyStateSeen captures the same safe props the builder produces', () => {
    trackEmptyStateSeen('companies-empty', 'Admin', 'companies');
    expect(mockCapture).toHaveBeenCalledWith('empty_state_seen', {
      state_id: 'companies-empty',
      role: 'Admin',
      module: 'companies',
    });
  });

  it('trackSearchUsed captures surface, result_count, and module — never the query text', () => {
    trackSearchUsed('companies-list', 4, 'companies');
    expect(mockCapture).toHaveBeenCalledWith('search_used', {
      search_surface: 'companies-list',
      result_count: 4,
      module: 'companies',
    });
  });

  it('trackProjectDetailOpened captures a route PATTERN and source, never a raw id', () => {
    trackProjectDetailOpened('/projects/:projectId', 'list');
    expect(mockCapture).toHaveBeenCalledWith('project_detail_opened', {
      route: '/projects/:projectId',
      source: 'list',
    });
  });

  it('trackProcurementDetailOpened captures a route PATTERN and source', () => {
    trackProcurementDetailOpened('/procurement/:procurementId', 'card');
    expect(mockCapture).toHaveBeenCalledWith('procurement_detail_opened', {
      route: '/procurement/:procurementId',
      source: 'card',
    });
  });

  it('trackProjectTabViewed captures a SAFE_TAB_ID-passing tab id verbatim', () => {
    trackProjectTabViewed('budget');
    expect(mockCapture).toHaveBeenCalledWith('project_tab_viewed', { tab_id: 'budget' });
  });

  it('trackProjectTabViewed normalizes a tab id that fails SAFE_TAB_ID to unknown_tab', () => {
    trackProjectTabViewed('Not Safe!');
    expect(mockCapture).toHaveBeenCalledWith('project_tab_viewed', { tab_id: 'unknown_tab' });
  });

  it('trackComingSoonClicked captures feature_id and module', () => {
    trackComingSoonClicked('board-pack-export', 'dashboard');
    expect(mockCapture).toHaveBeenCalledWith('coming_soon_clicked', {
      feature_id: 'board-pack-export',
      module: 'dashboard',
    });
  });

  it('trackFilterApplied captures filter_id and option_count, never the chosen value', () => {
    trackFilterApplied('status', 5, 'projects');
    expect(mockCapture).toHaveBeenCalledWith('filter_applied', {
      filter_id: 'status',
      option_count: 5,
      module: 'projects',
    });
  });

  it('captureHandledError forwards the handled error to the consent-gated client', () => {
    captureHandledError({ name: 'TypeError', message: 'boom', componentStack: 'at X' });
    expect(mockCaptureException).toHaveBeenCalledWith({
      name: 'TypeError',
      message: 'boom',
      componentStack: 'at X',
    });
  });

  it('trackOrgGroupPlan registers the organisation group with the plan id', () => {
    trackOrgGroupPlan('org-1', 'growth');
    expect(mockGroup).toHaveBeenCalledWith(ORG_GROUP_TYPE, 'org-1', { plan: 'growth' });
  });
});

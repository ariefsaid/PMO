import { afterEach, describe, expect, it, vi } from 'vitest';
import { requireLocalSupabaseUrl, requireMatchingLocalSupabaseUrls } from './localSupabaseUrl';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Supabase E2E URL guards', () => {
  describe('requireLocalSupabaseUrl', () => {
    it('accepts the local Supabase loopback origins on the default port', () => {
      expect(requireLocalSupabaseUrl(undefined)).toBe('http://127.0.0.1:54321');
      expect(requireLocalSupabaseUrl('http://localhost:54321/')).toBe('http://localhost:54321');
      expect(requireLocalSupabaseUrl('http://[::1]:54321')).toBe('http://[::1]:54321');
    });

    it('refuses another port unless PMO_E2E_SUPABASE_PORT names it', () => {
      expect(() => requireLocalSupabaseUrl('http://localhost:56321')).toThrow('destructive fixture setup requires a local Supabase URL');

      vi.stubEnv('PMO_E2E_SUPABASE_PORT', '56321');
      expect(requireLocalSupabaseUrl('http://localhost:56321/')).toBe('http://localhost:56321');
      expect(requireLocalSupabaseUrl('http://[::1]:56321')).toBe('http://[::1]:56321');
      // An unset URL follows the configured port too, so a second stack needs no explicit URL.
      expect(requireLocalSupabaseUrl(undefined)).toBe('http://127.0.0.1:56321');
      // And the default port is no longer approved while the env names another one.
      expect(() => requireLocalSupabaseUrl('http://localhost:54321')).toThrow('destructive fixture setup requires a local Supabase URL');
    });

    it('rejects hosted or non-local admin targets', () => {
      for (const url of [
        'https://example.supabase.co',
        'http://supabase.internal:54321',
        'https://127.0.0.1:54321',
        'not-a-url',
      ]) {
        expect(() => requireLocalSupabaseUrl(url)).toThrow('destructive fixture setup requires a local Supabase URL');
      }
    });

    it('rejects non-loopback hosts even when PMO_E2E_SUPABASE_PORT is set', () => {
      vi.stubEnv('PMO_E2E_SUPABASE_PORT', '56321');
      for (const url of [
        'https://example.supabase.co',
        'http://supabase.internal:56321',
        'https://127.0.0.1:56321',
        'not-a-url',
      ]) {
        expect(() => requireLocalSupabaseUrl(url)).toThrow('destructive fixture setup requires a local Supabase URL');
      }
    });

    it('rejects local URLs with a path or credentials', () => {
      expect(() => requireLocalSupabaseUrl('http://127.0.0.1:54321/rest/v1')).toThrow('destructive fixture setup requires a local Supabase URL');
      expect(() => requireLocalSupabaseUrl('http://admin:secret@127.0.0.1:54321')).toThrow('destructive fixture setup requires a local Supabase URL');
    });
  });

  describe('requireMatchingLocalSupabaseUrls', () => {
    it('returns the approved origin when admin and browser targets match', () => {
      expect(
        requireMatchingLocalSupabaseUrls('http://127.0.0.1:54321/', 'http://127.0.0.1:54321'),
      ).toBe('http://127.0.0.1:54321');
    });

    it('accepts matching targets on the PMO_E2E_SUPABASE_PORT port', () => {
      vi.stubEnv('PMO_E2E_SUPABASE_PORT', '56321');
      expect(
        requireMatchingLocalSupabaseUrls('http://127.0.0.1:56321', 'http://127.0.0.1:56321/'),
      ).toBe('http://127.0.0.1:56321');
    });

    it('rejects split local admin and browser targets', () => {
      expect(() =>
        requireMatchingLocalSupabaseUrls('http://127.0.0.1:54321', 'http://localhost:54321'),
      ).toThrow('destructive fixture setup requires the same local Supabase URL for admin and browser');

      vi.stubEnv('PMO_E2E_SUPABASE_PORT', '56321');
      expect(() =>
        requireMatchingLocalSupabaseUrls('http://127.0.0.1:56321', 'http://localhost:56321'),
      ).toThrow('destructive fixture setup requires the same local Supabase URL for admin and browser');
    });
  });
});

import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { HELP_URL } from '@/src/lib/legalConfig';
import { AuthHeader } from '@/src/auth/authFormPrimitives';

/**
 * Shared chrome for the public legal pages (FR-LEG-003/004/005/024/030/031,
 * NFR-LEG-003, AC-LEG-027..033). Renders OUTSIDE <Shell>, so it owns its own
 * <main id="main"> landmark + "Skip to main content" link — mirroring the
 * in-shell pattern at AppShell.tsx:142-145,167-168 — because the bare public
 * page cannot inherit the shell's <main> (M10).
 *
 * DESIGN.md tokens: page-title (h1 24/700/-0.02em), heading (h2 20/700/-0.01em),
 * body (14/1.6), support (14). Calm control surface: content on the
 * tinted secondary ground, hairline border, muted-foreground secondary text —
 * no shadows (Flat-By-Default). Links use text-primary-text (the AA blue token,
 * index.css:46) — NOT text-primary (the action fill, sub-AA on dark per DESIGN.md).
 */
export interface LegalPageLayoutProps {
  title: string;
  /** Drives the sibling cross-link: terms→Privacy, privacy→Terms. */
  variant: 'terms' | 'privacy';
  children: React.ReactNode;
}

export const LegalPageLayout: React.FC<LegalPageLayoutProps> = ({
  title,
  variant,
  children,
}) => {
  // C4: the shared legal chrome is translated too (legal catalogue), so the page does not go
  // half-English the moment a reader switches language.
  const { t, i18n } = useTranslation('legal');
  // C4: the legal BODY is a contract — no machine-translated clause may ship (Director ruling), so
  // `terms`/`privacy` in the `id` catalogue are verbatim copies of `en`. A reader on Bahasa is told
  // that once, in Bahasa; the line never renders in English (`en` catalogue carries it for key parity).
  const englishOnlyBody = i18n.language?.toLowerCase().startsWith('id') ?? false;
  // Auth-aware back link (FR-LEG-005, AC-LEG-030). session===null → unauthed
  // primary audience → /login (RequireAuth bounces / → /login); session present → /.
  // AuthProvider mounts at the App root above the router, so this resolves on both.
  const { session } = useAuth();
  const back = session
    ? { label: t('layout.backToApp', 'Back to app'), to: '/' }
    : { label: t('layout.backToSignIn', 'Back to sign in'), to: '/login' };
  const crossLink =
    variant === 'terms'
      ? { label: t('layout.privacy', 'Privacy'), to: '/privacy' }
      : { label: t('layout.terms', 'Terms'), to: '/terms' };

  return (
    <div className="min-h-[100dvh] bg-secondary/35">
      {/* Skip link — mirrors AppShell.tsx:142-145 (AC-LEG-033). */}
      <a
        href="#main"
        className="sr-only z-[1000] rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground focus:not-sr-only focus:absolute focus:left-3 focus:top-3"
      >
        {t('layout.skip', 'Skip to main content')}
      </a>

      {/* One brand header, the same AuthHeader the sign-in, reset and update-password screens carry. */}
      <div className="mx-auto max-w-3xl px-5 pt-10 max-[921px]:px-4 max-[921px]:pt-6">
        <AuthHeader as="div" className="justify-start" />
      </div>

      <main
        id="main"
        tabIndex={-1}
        className="mx-auto max-w-3xl px-5 pb-16 pt-6 outline-none max-[921px]:px-4 max-[921px]:pt-5"
      >
        {/* Page title — page-title token (24/700/-0.02em); the single h1 (AC-LEG-004/027). */}
        <h1 className="text-page font-bold tracking-[-0.02em] text-foreground">
          {title}
        </h1>

        {/* Top navigation row (FR-LEG-024/030/031). A <div>, not <nav>, so the bare
            page has no nav landmark — "AppShell does not render" (AC-LEG-001/002) is
            unambiguous and the icon/overflow gates see a clean structure. */}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-control">
          <Link to={back.to} className="font-medium text-primary-text hover:underline">
            {back.label}
          </Link>
          <span aria-hidden className="text-muted-foreground">·</span>
          <Link to={crossLink.to} className="font-medium text-primary-text hover:underline">
            {crossLink.label}
          </Link>
          {HELP_URL && (
            <>
              <span aria-hidden className="text-muted-foreground">·</span>
              <a
                href={HELP_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t('layout.helpAria', 'Help, contact support via WhatsApp')}
                className="font-medium text-primary-text hover:underline"
              >
                {t('layout.help', 'Help')}
              </a>
            </>
          )}
        </div>

        <hr className="my-6 border-border" />

        {/* One plain line, above the body, Indonesian locale only (C4). Add-only: the body and
            every control above it keep their existing position. */}
        {englishOnlyBody && (
          <p className="mb-6 text-control leading-[1.6] text-muted-foreground">
            {t('layout.englishOnly', 'The legal text is provided in English.')}
          </p>
        )}

        {/* Body/prose container (14/1.6 for readability). Children = the <h2> sections. */}
        <div className="space-y-6 text-control leading-[1.6] text-foreground">{children}</div>
      </main>
    </div>
  );
};

/**
 * Contents list: one link per section. A labelled list, not a <nav>, because the bare legal page
 * carries no nav landmark (AC-LEG-001/002).
 */
export const LegalContents: React.FC<{ label: string; sections: { id: string; title: string }[] }> = ({
  label,
  sections,
}) => (
  <div>
    {/* A fixed id: the legal pages render identical markup every time (AC-LEG-035). */}
    <p id="legal-contents" className="font-semibold text-foreground">
      {label}
    </p>
    <ul aria-labelledby="legal-contents" className="mt-1 grid sm:grid-cols-2 sm:gap-x-6">
      {sections.map((section) => (
        <li key={section.id}>
          <a
            href={`#${section.id}`}
            className="touch-target inline-flex min-h-[var(--control-height)] items-center font-medium text-primary-text hover:underline"
          >
            {section.title}
          </a>
        </li>
      ))}
    </ul>
  </div>
);

/**
 * Shared section wrapper: h2 (heading token 20/700/-0.01em) + prose body.
 * With an `id` it is a link target that takes focus, so Tab continues from the section.
 */
export const LegalSection: React.FC<{ id?: string; title: string; children: React.ReactNode }> = ({
  id,
  title,
  children,
}) => (
  <section id={id} tabIndex={id ? -1 : undefined} className="scroll-mt-4 space-y-2">
    <h2 className="text-section font-bold tracking-[-0.01em] text-foreground">
      {title}
    </h2>
    {children}
  </section>
);

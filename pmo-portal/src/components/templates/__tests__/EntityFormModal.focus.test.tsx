import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { useState } from 'react';

/**
 * EntityFormModal — focus behaviour + rejected-save error region.
 *
 * Graduated from the 2026-07-28 rendered Discover pass (ADR-0030), which found two
 * WCAG Level A defects in the shared primitive behind every entity form:
 *
 *  - AC-A11Y-FORM-001 (WCAG 2.1.2 No Keyboard Trap) — `useEntityForm` surfaces a
 *    field error on BLUR; the modal then moved focus to the first invalid field
 *    whenever an error summary was present. Blur → summary → refocus → loop: focus
 *    could never leave the first required field. Only a SUBMIT-surfaced summary may
 *    move focus.
 *  - AC-ERR-001 / AC-A11Y-MODAL-001 — a rejected save left no persistent in-dialog
 *    evidence (only a corner toast that self-dismissed) and dumped focus on <body>,
 *    from where Tab walked into the background behind the dialog.
 */

type Analytics = typeof import('@/src/lib/analytics');
const analytics = vi.hoisted(() => ({ trackFormValidationFailed: vi.fn<Analytics['trackFormValidationFailed']>() }));
vi.mock('@/src/lib/analytics', async importOriginal => ({
  ...await importOriginal<Analytics>(),
  trackFormValidationFailed: analytics.trackFormValidationFailed,
} satisfies Analytics));

import { EntityFormModal } from '../EntityFormModal';
import { useEntityForm } from '@/src/components/blocks/form';
import { TextField, SelectField } from '@/src/components/blocks/fields';

interface Values {
  full_name: string;
  company_id: string;
}

const validate = (v: Values) => {
  const e: Partial<Record<keyof Values, string>> = {};
  if (!v.full_name.trim()) e.full_name = 'A contact name is required.';
  if (!v.company_id) e.company_id = 'Select a company.';
  return e;
};

const RLS_DENIAL = Object.assign(
  new Error('new row violates row-level security policy for table "contacts"'),
  { code: '42501' },
);

/**
 * Mirrors the real Contacts create form: two CONSECUTIVE required fields — the
 * shape the Discover pass found unescapable, because tabbing out of field 1
 * surfaced its error and bounced focus back, and field 2 did the same.
 */
const Harness: React.FC<{ onValid?: (v: Values) => Promise<void>; onClose?: () => void }> = ({ onValid, onClose = () => {} }) => {
  const form = useEntityForm<Values>({
    initialValues: { full_name: '', company_id: '' },
    validate,
    idPrefix: 'contact-form',
    requiredFields: ['full_name', 'company_id'],
  });
  const [saveError, setSaveError] = useState<{ headline: string; detail?: string } | null>(null);

  const nameField = form.fieldProps('full_name');
  const companyField = form.fieldProps('company_id');

  const errorSummary = [
    form.errors.full_name ? { fieldId: nameField.id, message: form.errors.full_name } : null,
    form.errors.company_id ? { fieldId: companyField.id, message: form.errors.company_id } : null,
  ].filter(Boolean) as { fieldId: string; message: string }[];

  return (
    <EntityFormModal
      open
      title="New contact"
      submitLabel="Create contact"
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit(async (values) => {
          if (!onValid) return;
          try {
            await onValid(values);
          } catch {
            setSaveError({
              headline: "You don't have permission to do that.",
              detail: 'Ask an administrator to grant you access, then try again.',
            });
          }
        });
      }}
      onClose={onClose}
      loading={form.isSubmitting}
      dirty={form.isDirty}
      errorSummary={errorSummary.length ? errorSummary : undefined}
      submitError={saveError}
    >
      <TextField
        id={nameField.id}
        label="Full name"
        required
        value={nameField.value}
        onChange={nameField.onChange}
        onBlur={nameField.onBlur}
        error={nameField.error}
      />
      <SelectField
        id={companyField.id}
        label="Company"
        required
        value={companyField.value}
        onChange={companyField.onChange}
        onBlur={companyField.onBlur}
        error={companyField.error}
        options={[
          { value: '', label: 'Select a company…' },
          { value: 'co-1', label: 'Cascade Port Authority' },
        ]}
      />
      <TextField id="contact-form-title" label="Title" value="" onChange={() => {}} />
    </EntityFormModal>
  );
};

/** `useEntityForm` ignores blur until the first task after mount has elapsed. */
const flushMount = async () => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};

describe('AC-A11Y-FORM-001: blur-surfaced errors must never move focus (WCAG 2.1.2)', () => {
  it('AC-A11Y-FORM-002: keyboard escapes both required fields and reaches enabled Create contact', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await flushMount();
    await waitFor(() => expect(screen.getByLabelText(/^Full name/)).toHaveFocus());
    const name = screen.getByLabelText(/^Full name/);
    const company = screen.getByLabelText(/^Company/);
    expect(name).toHaveFocus();
    await user.tab();
    expect(company).toHaveFocus();
    await user.tab();
    expect(screen.getByLabelText('Title')).toHaveFocus();
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    expect(name).toHaveFocus();
    await user.type(name, 'Keyboard Contact');
    await user.tab();
    expect(company).toHaveFocus();
    await user.selectOptions(company, 'co-1');
    const submit = screen.getByRole('button', { name: 'Create contact' });
    for (let i = 0; i < 20 && document.activeElement !== submit; i += 1) {
      await user.tab();
      expect(document.activeElement).not.toBe(name);
      expect(document.activeElement).not.toBe(company);
    }
    expect(submit).toHaveFocus();
    expect(submit).toBeEnabled();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('AC-A11Y-FORM-001: tabbing out of an empty required field moves focus onward and does not return', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await flushMount();
    await waitFor(() => expect(screen.getByLabelText(/^Full name/)).toHaveFocus());

    const name = screen.getByLabelText(/^Full name/);
    const company = screen.getByLabelText(/^Company/);
    expect(name).toHaveFocus();

    await user.tab();
    expect(company).toHaveFocus();
    expect(name).not.toHaveFocus();
  });

  it('AC-A11Y-FORM-001: a SECOND consecutive required field is also escapable (the Contacts trap)', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await flushMount();
    await waitFor(() => expect(screen.getByLabelText(/^Full name/)).toHaveFocus());

    await user.tab(); // name → company (company_id is required + empty → its error surfaces too)
    await user.tab(); // company → title
    expect(screen.getByLabelText('Title')).toHaveFocus();
  });

  it('AC-A11Y-FORM-001: Shift+Tab out of an invalid field moves backward and does not return', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await flushMount();
    await waitFor(() => expect(screen.getByLabelText(/^Full name/)).toHaveFocus());

    const name = screen.getByLabelText(/^Full name/);
    await user.tab({ shift: true });
    expect(name).not.toHaveFocus();
    expect(screen.getByRole('button', { name: /close/i })).toHaveFocus();
  });

  it('AC-A11Y-FORM-001: a SUBMIT-surfaced summary still moves focus to the first invalid field', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await flushMount();
    await waitFor(() => expect(screen.getByLabelText(/^Full name/)).toHaveFocus());

    // Leave both required fields empty and submit via the footer button.
    await user.click(screen.getByRole('button', { name: 'Create contact' }));
    await waitFor(() => expect(screen.getByLabelText(/^Full name/)).toHaveFocus());
    expect(screen.getByRole('alert', { name: 'Form errors' })).toHaveTextContent('Fix 2 fields');
  });
});

describe('AC-ERR-001: a rejected save leaves persistent in-dialog evidence', () => {
  it('AC-ERR-001: a rejected onValid renders a persistent in-dialog error and returns focus to an in-dialog control', async () => {
    const user = userEvent.setup();
    render(<Harness onValid={() => Promise.reject(RLS_DENIAL)} />);
    await flushMount();

    await user.type(screen.getByLabelText(/^Full name/), 'Jane Doe');
    await user.selectOptions(screen.getByLabelText(/^Company/), 'co-1');
    await user.click(screen.getByRole('button', { name: 'Create contact' }));

    // Persistent (not a transient toast) in-dialog error, inside the dialog.
    const dialog = screen.getByRole('dialog');
    const region = await screen.findByTestId('entity-modal-save-error');
    expect(dialog).toContainElement(region);
    expect(region).toHaveTextContent(/permission/i);

    // Focus is returned INTO the dialog, not left on <body>.
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    expect(document.activeElement).not.toBe(document.body);
  });

  it('AC-ERR-001: the in-dialog save error clears when the user submits again', async () => {
    const user = userEvent.setup();
    const onValid = vi
      .fn<(v: Values) => Promise<void>>()
      .mockRejectedValueOnce(RLS_DENIAL)
      .mockResolvedValueOnce(undefined);
    render(<Harness onValid={onValid} />);
    await flushMount();

    await user.type(screen.getByLabelText(/^Full name/), 'Jane Doe');
    await user.selectOptions(screen.getByLabelText(/^Company/), 'co-1');
    await user.click(screen.getByRole('button', { name: 'Create contact' }));
    await screen.findByTestId('entity-modal-save-error');

    await user.click(screen.getByRole('button', { name: 'Create contact' }));
    await waitFor(() =>
      expect(screen.queryByTestId('entity-modal-save-error')).not.toBeInTheDocument(),
    );
  });
});

describe('AC-A11Y-MODAL-001: the background cannot be tabbed into while the dialog is open', () => {
  it('AC-A11Y-MODAL-001: the app shell is inert while the dialog is open and restored on close', async () => {
    const shell = document.createElement('div');
    shell.setAttribute('data-app-shell', 'root');
    shell.innerHTML = '<a href="#main">Skip to main content</a>';
    document.body.appendChild(shell);

    const { unmount } = render(<Harness />);
    await flushMount();
    expect(shell).toHaveAttribute('inert');

    unmount();
    expect(shell).not.toHaveAttribute('inert');
    shell.remove();
  });
});

/**
 * AC-A11Y-MODAL-002 (#785 Discover pass): after DISCARD on a dirty form, focus landed on <body>. The discard confirm
 * holds its own share of the background `inert`, and both dialogs leave in the same commit — so the form's restore
 * focused a trigger that was still inert (a silent no-op). Focus must return to the trigger on EVERY close path.
 */
describe('AC-A11Y-MODAL-002: focus returns to the trigger on every close path', () => {
  const Opener: React.FC = () => {
    const [open, setOpen] = useState(false);
    const [value, setValue] = useState('');
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>Open form</button>
        {open && (
          <EntityFormModal
            open
            title="New contact"
            submitLabel="Create contact"
            onSubmit={(e) => e.preventDefault()}
            onClose={() => { setOpen(false); setValue(''); }}
            dirty={value !== ''}
          >
            <TextField id="restore-name" label="Full name" value={value} onChange={setValue} />
          </EntityFormModal>
        )}
      </>
    );
  };

  // jsdom does not implement `inert`; browsers make focus() on an inert element a silent no-op (HTML spec, "inert"
  // subtrees are not focusable). Emulate exactly that rule so the test sees what a browser does.
  const nativeFocus = HTMLElement.prototype.focus;
  const withShell = async (run: (user: ReturnType<typeof userEvent.setup>) => Promise<void>) => {
    const focusSpy = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, opts?: FocusOptions) {
      if (this.closest('[inert]')) return;
      nativeFocus.call(this, opts);
    });
    const shell = document.createElement('div');
    shell.setAttribute('data-app-shell', 'root');
    document.body.appendChild(shell);
    const user = userEvent.setup();
    const view = render(<Opener />, { container: shell });
    try {
      await user.click(screen.getByRole('button', { name: 'Open form' }));
      await flushMount();
      await run(user);
    } finally {
      view.unmount();
      shell.remove();
      focusSpy.mockRestore();
    }
  };
  const trigger = () => screen.getByRole('button', { name: 'Open form' });

  it.each([
    ['Cancel on a clean form', async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Cancel' }))],
    ['Esc on a clean form', async (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
    ['the close icon on a clean form', async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Close' }))],
    ['Discard after Cancel on a dirty form', async (user: ReturnType<typeof userEvent.setup>) => {
      await user.type(screen.getByLabelText('Full name'), 'Jane');
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      await user.click(await screen.findByRole('button', { name: 'Discard' }));
    }],
    ['Discard after Esc on a dirty form', async (user: ReturnType<typeof userEvent.setup>) => {
      await user.type(screen.getByLabelText('Full name'), 'Jane');
      await user.keyboard('{Escape}');
      await user.click(await screen.findByRole('button', { name: 'Discard' }));
    }],
  ])('AC-A11Y-MODAL-002 %s returns focus to the trigger, never <body>', async (_label, close) => {
    await withShell(async (user) => {
      await close(user);
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await waitFor(() => expect(trigger()).toHaveFocus());
      expect(document.activeElement).not.toBe(document.body);
    });
  });

  it('AC-A11Y-MODAL-002 Keep editing returns focus into the form, and a later Discard still restores the trigger', async () => {
    await withShell(async (user) => {
      await user.type(screen.getByLabelText('Full name'), 'Jane');
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      await user.click(await screen.findByRole('button', { name: 'Keep editing' }));
      expect(screen.getByRole('dialog', { name: 'New contact' }).contains(document.activeElement)).toBe(true);
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      await user.click(await screen.findByRole('button', { name: 'Discard' }));
      await waitFor(() => expect(trigger()).toHaveFocus());
    });
  });
});

describe('AC-A11Y-FORM-003: a form whose first field is a picker opens on the picker', () => {
  it('AC-A11Y-FORM-003 the Combobox trigger, not the next text box, takes focus on open', async () => {
    const { Combobox } = await import('@/src/components/blocks/fields/Combobox');
    render(
      <EntityFormModal open title="New invoice" submitLabel="Create" onSubmit={(e) => e.preventDefault()} onClose={() => {}}>
        <Combobox label="ERP item" value={null} onChange={() => {}} loadOptions={async () => []} required />
        <TextField id="inv-desc" label="Description" value="WO-1 — Phase 1" onChange={() => {}} />
      </EntityFormModal>,
    );
    await flushMount();
    // The dialog moves focus after its own mount task, like every other case in this file.
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'ERP item' })).toHaveFocus());
  });
});

describe('#3570: a refused save goes to the first invalid field without help from the form', () => {
  /** A form that checks its own values and only marks the fields: no summary, no focus call. */
  const MarkedOnly: React.FC<{ refuse?: boolean }> = ({ refuse }) => {
    const [bad, setBad] = useState(false);
    const [saveError, setSaveError] = useState<{ headline: string } | null>(null);
    return (
      <EntityFormModal open appValidates title="New item" submitLabel="Create" onClose={() => {}} submitError={saveError}
        onSubmit={(e) => { e.preventDefault(); if (refuse) void Promise.resolve().then(() => { setBad(true); setSaveError({ headline: 'The code is already used.' }); }); else setBad(true); }}>
        <TextField id="m-name" label="Name" value="Cable" onChange={() => {}} />
        <TextField id="m-code" label="Code" value="C-1" onChange={() => {}} error={bad ? 'Already used' : undefined} />
        <TextField id="m-unit" label="Unit" value="" onChange={() => {}} error={bad ? 'Choose a unit' : undefined} />
      </EntityFormModal>
    );
  };

  it('moves focus to the first field the form marked', async () => {
    const user = userEvent.setup();
    render(<MarkedOnly />);
    await user.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(screen.getByLabelText('Code')).toHaveFocus());
  });

  it('moves focus to the marked field when the server refused the save, and keeps the reason on screen', async () => {
    const user = userEvent.setup();
    render(<MarkedOnly refuse />);
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByTestId('entity-modal-save-error')).toHaveTextContent('The code is already used.');
    await waitFor(() => expect(screen.getByLabelText('Code')).toHaveFocus());
  });
});

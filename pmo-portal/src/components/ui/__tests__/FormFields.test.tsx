import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { formatMoneyInputDraft } from '@/src/lib/format';
import { NumberField, FileInput, FormActions } from '../FormFields';
import { FieldError, FormErrorStrip, FormGrid, FormSection } from '@/src/components/blocks/form';
import { TextField, TextArea, SelectField } from '@/src/components/blocks/fields';

afterEach(() => resetActiveLocale());

it('shows month names in the app language while retaining the native month value and editing', () => {
  setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
  const onChange = vi.fn();
  render(<TextField label="Month" type="month" value="2026-01" onChange={onChange} />);
  expect(screen.getByText('Januari 2026')).toBeInTheDocument();
  const input = screen.getByLabelText('Month');
  expect(input).toHaveValue('2026-01');
  fireEvent.change(input, { target: { value: '2026-02' } });
  expect(onChange).toHaveBeenCalledWith('2026-02');
});

// ---------------------------------------------------------------------------
// Shared form field primitives (crud-components §2.1, §2.2). Each is built on
// the shipped `input` token shell; the wrapper wires the field a11y
// (label/htmlFor, aria-required/invalid/describedby) — the single source of
// field accessibility. Tests assert real rendered a11y + behavior, not mocks.
// ---------------------------------------------------------------------------

describe('TextField: label + a11y wiring', () => {
  it('renders a visible <label> associated to the input via htmlFor/id', () => {
    render(<TextField label="Opportunity name" value="" onChange={() => {}} />);
    const input = screen.getByLabelText('Opportunity name');
    expect(input.tagName).toBe('INPUT');
    expect(input).toHaveAttribute('id');
  });

  it('required => asterisk + aria-required on the input', () => {
    render(<TextField label="Opportunity name" required value="" onChange={() => {}} />);
    const input = screen.getByLabelText(/Opportunity name/);
    expect(input).toHaveAttribute('aria-required', 'true');
    // the visible asterisk (color-not-only: text + destructive, not red alone)
    expect(screen.getByText('*')).toBeInTheDocument();
  });

  it('error => aria-invalid + a role="alert" message wired via aria-describedby (state never by color alone)', () => {
    render(
      <TextField
        label="Opportunity name"
        value=""
        onChange={() => {}}
        error="Opportunity name is required."
      />,
    );
    const input = screen.getByLabelText('Opportunity name');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Opportunity name is required.');
    const describedby = input.getAttribute('aria-describedby');
    expect(describedby).toBeTruthy();
    expect(document.getElementById(describedby!.split(' ').pop()!)).toBe(alert);
    // the error carries a leading icon, not red text alone
    expect(alert.querySelector('svg')).toBeTruthy();
  });

  it('helper text is wired via aria-describedby when present', () => {
    render(
      <TextField
        label="Reference"
        value=""
        onChange={() => {}}
        helper="Optional customer contract reference"
      />,
    );
    const input = screen.getByLabelText('Reference');
    const describedby = input.getAttribute('aria-describedby');
    expect(describedby).toBeTruthy();
    expect(
      screen.getByText('Optional customer contract reference'),
    ).toBeInTheDocument();
  });

  it('fires onChange with the typed value', async () => {
    const onChange = vi.fn();
    render(<TextField label="Name" value="" onChange={onChange} />);
    await userEvent.type(screen.getByLabelText('Name'), 'A');
    expect(onChange).toHaveBeenCalledWith('A');
  });

  it('disabled => disabled input (distinct from read-only)', () => {
    render(<TextField label="Name" value="x" onChange={() => {}} disabled />);
    expect(screen.getByLabelText('Name')).toBeDisabled();
  });

  it('CMP-023: password reveal button is in the normal tab sequence and toggles input type', async () => {
    render(<TextField label="API Token" type="password" value="secret-123" onChange={() => {}} />);
    const input = screen.getByLabelText('API Token');
    expect(input).toHaveAttribute('type', 'password');
    const toggle = screen.getByRole('button', { name: 'Show value' });
    expect(toggle).not.toHaveAttribute('tabindex', '-1');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(toggle);
    expect(input).toHaveAttribute('type', 'text');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Hide value' })).toBeInTheDocument();
  });
});

describe('formatMoneyInputDraft', () => {
  it('formats grouping and decimal separators for Indonesian and English input', () => {
    expect(formatMoneyInputDraft('1234567,89', 'id-ID')).toBe('1.234.567,89');
    expect(formatMoneyInputDraft('1234567.89', 'en-US')).toBe('1,234,567.89');
    expect(formatMoneyInputDraft('1234,', 'id-ID')).toBe('1.234,');
    expect(formatMoneyInputDraft('1234.', 'en-US')).toBe('1,234.');
  });

  it('leaves an invalid draft available to validation without dropping digits', () => {
    expect(formatMoneyInputDraft('12x34', 'en-US')).toBe('12x34');
  });
});

describe('TextArea: multi-line', () => {
  it('renders a labelled textarea and fires onChange', async () => {
    const onChange = vi.fn();
    render(<TextArea label="Description" value="" onChange={onChange} />);
    const ta = screen.getByLabelText('Description');
    expect(ta.tagName).toBe('TEXTAREA');
    await userEvent.type(ta, 'x');
    expect(onChange).toHaveBeenCalledWith('x');
  });

  it('error => aria-invalid + role="alert"', () => {
    render(<TextArea label="Notes" value="" onChange={() => {}} error="Notes required." />);
    expect(screen.getByLabelText('Notes')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Notes required.');
  });
});

describe('FormSection: fieldset/legend grouping', () => {
  it('renders a fieldset with the legend and its children', () => {
    render(
      <FormSection legend="Contact details">
        <TextField label="Email" value="" onChange={() => {}} />
      </FormSection>,
    );
    expect(screen.getByText('Contact details').tagName).toBe('LEGEND');
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
  });
});

describe('SelectField: native select for short fixed enums', () => {
  it('renders a native <select> with the provided options and current value', () => {
    render(
      <SelectField
        label="Origination stage"
        value="Lead"
        onChange={() => {}}
        options={[
          { value: 'Lead', label: 'Lead' },
          { value: 'Internal project', label: 'Internal project' },
        ]}
      />,
    );
    const select = screen.getByLabelText('Origination stage');
    expect(select.tagName).toBe('SELECT');
    expect(select).toHaveValue('Lead');
    expect(screen.getByRole('option', { name: 'Internal project' })).toBeInTheDocument();
  });

  it('fires onChange with the selected value', () => {
    const onChange = vi.fn();
    render(
      <SelectField
        label="Stage"
        value="Lead"
        onChange={onChange}
        options={[
          { value: 'Lead', label: 'Lead' },
          { value: 'Internal project', label: 'Internal project' },
        ]}
      />,
    );
    fireEvent.change(screen.getByLabelText('Stage'), { target: { value: 'Internal project' } });
    expect(onChange).toHaveBeenCalledWith('Internal project');
  });

  it('renders a disabled placeholder option when placeholder is given', () => {
    render(
      <SelectField
        label="Type"
        value=""
        onChange={() => {}}
        placeholder="Select a type…"
        options={[{ value: 'client', label: 'Client' }]}
      />,
    );
    const placeholder = screen.getByRole('option', { name: 'Select a type…' });
    expect(placeholder).toBeDisabled();
  });

  it('hideLabel keeps the label as the accessible name but renders no visible label text', () => {
    render(
      <SelectField
        hideLabel
        label="Status for Survey the site"
        value="To Do"
        onChange={() => {}}
        options={[
          { value: 'To Do', label: 'To Do' },
          { value: 'Done', label: 'Done' },
        ]}
      />,
    );
    // Still reachable by its accessible name (sr-only label), so a11y is preserved.
    const select = screen.getByLabelText('Status for Survey the site');
    expect(select.tagName).toBe('SELECT');
    // The visible label is hidden (sr-only), never a visible field caption in the row.
    const label = document.querySelector('label');
    expect(label).not.toBeNull();
    expect(label).toHaveClass('sr-only');
  });

});

describe('FieldError: standalone inline error', () => {

  it('renders role="alert" with an icon + text', () => {
    render(<FieldError id="x-err">Select a client company.</FieldError>);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveAttribute('id', 'x-err');
    expect(alert).toHaveTextContent('Select a client company.');
    expect(alert.querySelector('svg')).toBeTruthy();
  });

  it('renders nothing when no children', () => {
    const { container } = render(<FieldError id="x-err">{null}</FieldError>);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });
});

describe('FormErrorStrip: failed-submit recovery', () => {
  it('C16 scrolls the shared error strip into view and focuses it at a 390px form with fixed actions', async () => {
    const originalWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
    const FailedForm = () => {
      const [error, setError] = React.useState<string | null>(null);
      return (
        <form onSubmit={(event) => { event.preventDefault(); setError('Could not save this form.'); }}>
          <div style={{ minHeight: 1200 }} />
          <FormErrorStrip>{error}</FormErrorStrip>
          <div className="fixed bottom-0">
            <button type="submit">Save</button>
          </div>
        </form>
      );
    };

    try {
      render(<FailedForm />);
      await userEvent.click(screen.getByRole('button', { name: 'Save' }));

      const strip = await screen.findByRole('alert');
      expect(strip).toHaveTextContent('Could not save this form.');
      expect(scrollIntoView.mock.contexts).toContain(strip);
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
      expect(strip).toHaveFocus();
    } finally {
      scrollIntoView.mockRestore();
      if (originalWidth) Object.defineProperty(window, 'innerWidth', originalWidth);
    }
  });
});

describe('FileInput: labelled native selection', () => {
  it('keeps the selected file and change event available to its caller', async () => {
    const onChange = vi.fn();
    render(
      <>
        <label htmlFor="supporting-file">Supporting file</label>
        <FileInput id="supporting-file" accept=".csv" onChange={onChange} />
      </>,
    );

    const file = new File(['name,value'], 'rates.csv', { type: 'text/csv' });
    const input = screen.getByLabelText('Supporting file') as HTMLInputElement;
    await userEvent.upload(input, file);

    expect(input.files?.[0]).toBe(file);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe('FileInput: the app draws the words, not the browser (fix/walk-people item 11)', () => {
  it('shows its own button and "no file chosen" line, then the chosen file name', async () => {
    render(
      <>
        <label htmlFor="proof">Proof</label>
        <FileInput id="proof" />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Choose file' })).toBeInTheDocument();
    expect(screen.getByText('No file chosen')).toBeInTheDocument();
    await userEvent.upload(screen.getByLabelText('Proof'), new File(['x'], 'photo.png', { type: 'image/png' }));
    expect(screen.getByText('photo.png')).toBeInTheDocument();
    expect(screen.queryByText('No file chosen')).toBeNull();
  });

  it('puts the app language on native date and time controls so the browser names their parts in it', () => {
    render(<TextField label="Send time" type="time" value="08:00" onChange={() => {}} />);
    expect((screen.getByLabelText('Send time') as HTMLInputElement).lang).not.toBe('');
  });
});

describe('TextArea: ref forwarding', () => {
  it('forwards the ref to the labelled textarea', () => {
    const ref = React.createRef<HTMLTextAreaElement>();
    render(<TextArea ref={ref} label="Notes" value="" onChange={() => {}} />);
    expect(ref.current).toBe(screen.getByLabelText('Notes'));
  });
});

describe('FormGrid / FormActions: composition', () => {
  it('FormGrid renders its children', () => {
    render(
      <FormGrid>
        <TextField label="A" value="" onChange={() => {}} />
        <TextField label="B" value="" onChange={() => {}} />
      </FormGrid>,
    );
    expect(screen.getByLabelText('A')).toBeInTheDocument();
    expect(screen.getByLabelText('B')).toBeInTheDocument();
  });

  it('FormActions renders Cancel (outline) + a primary submit; primary last in DOM order', () => {
    render(
      <FormActions
        submitLabel="Create deal"
        onCancel={() => {}}
      />,
    );
    const buttons = screen.getAllByRole('button');
    expect(buttons[0]).toHaveTextContent('Cancel');
    expect(buttons[1]).toHaveTextContent('Create deal');
    expect(buttons[1].className).toContain('bg-primary');
  });

  it('FormActions puts a second action between Cancel and the primary submit', () => {
    render(<FormActions submitLabel="Submit" onCancel={() => {}} extraActions={<button type="button">Save draft</button>} />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Cancel', 'Save draft', 'Submit']);
  });

  it('FormActions disables submit when disabled, shows spinner + aria-busy when loading', () => {
    const { rerender } = render(
      <FormActions submitLabel="Save" onCancel={() => {}} disabled />,
    );
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    rerender(<FormActions submitLabel="Save" onCancel={() => {}} loading />);
    expect(screen.getByTestId('button-spinner')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-busy', 'true');
  });

  it('FormActions wires onCancel + the submit button is type=submit (form submit path)', async () => {
    const onCancel = vi.fn();
    render(<FormActions submitLabel="Save" onCancel={onCancel} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('type', 'submit');
  });
});

/**
 * I-4 (rendered Discover pass, 2026-07-22) — `hideLabel` on the text/number fields.
 *
 * `FieldShell` and `SelectField` already had it, for exactly this case: a control inside a table cell,
 * where a visible caption is noise. `NumberField` did not, so the budget ETC editor was hand-rolled
 * instead — and shipped with no `aria-invalid` / `aria-describedby` at all. Making the primitive cover
 * the case is what removes the reason to hand-roll one.
 */
describe('NumberField / TextField — hideLabel keeps the accessible name (I-4)', () => {
  it('NumberField with hideLabel is still named, and its label is visually hidden', () => {
    render(<NumberField label="Estimate to complete" hideLabel value="10" onChange={() => {}} />);
    const field = screen.getByLabelText('Estimate to complete');
    expect(field).toBeInTheDocument();
    expect(document.querySelector('label')).toHaveClass('sr-only');
  });

  it('NumberField with hideLabel still wires an error to the field (aria-invalid + describedby)', () => {
    render(
      <NumberField label="Estimate to complete" hideLabel value="-5" onChange={() => {}} error="Enter a valid amount" />,
    );
    const field = screen.getByLabelText('Estimate to complete');
    const alert = screen.getByRole('alert');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field.getAttribute('aria-describedby') ?? '').toContain(alert.id);
  });

  it('TextField with hideLabel is still named', () => {
    render(<TextField label="Search term" hideLabel value="x" onChange={() => {}} />);
    expect(screen.getByLabelText('Search term')).toBeInTheDocument();
  });
});

/**
 * #2092 (WIG, Forms) — the shared defaults every field inherits: `autoComplete="off"` on non-auth
 * fields (dodges password-manager / saved-value prompts), no spellcheck on codes and emails, a
 * `name` derived from the field id, and an escape hatch so a call site can still opt in to a real
 * autofill token. Fixing it here covers ~200 call sites at once.
 */
describe('#2092 shared field defaults: autoComplete, spellCheck, name', () => {
  it('#2092 AC1: a code field gets no spellcheck squiggles and no autocorrect', () => {
    render(<TextField label="ERP account" code value="4100-01" onChange={() => {}} />);
    const input = screen.getByLabelText('ERP account');
    expect(input).toHaveAttribute('spellcheck', 'false');
    expect(input).toHaveAttribute('autocomplete', 'off');
    expect(input).toHaveAttribute('autocorrect', 'off');
    expect(input).toHaveAttribute('autocapitalize', 'off');
  });

  it("#2092 AC2: a non-auth text field defaults autoComplete='off' (never the user's own saved value)", () => {
    render(<TextField label="Contract reference" value="" onChange={() => {}} />);
    expect(screen.getByLabelText('Contract reference')).toHaveAttribute('autocomplete', 'off');
  });

  it("#2092 AC2: an email field is typed, uncorrected and not autofilled with the signed-in admin's address", () => {
    render(<TextField label="Email" type="email" value="" onChange={() => {}} />);
    const input = screen.getByLabelText('Email');
    expect(input).toHaveAttribute('type', 'email');
    expect(input).toHaveAttribute('autocomplete', 'off');
    expect(input).toHaveAttribute('spellcheck', 'false');
  });

  it('keeps the browser’s own credential autofill on a password field (auth type)', () => {
    render(<TextField label="API Token" type="password" value="" onChange={() => {}} />);
    expect(screen.getByLabelText('API Token')).not.toHaveAttribute('autocomplete');
  });

  it('an explicit autoComplete / spellCheck still wins over the default', () => {
    render(
      <TextField
        label="Website"
        type="url"
        autoComplete="url"
        spellCheck
        value=""
        onChange={() => {}}
      />,
    );
    const input = screen.getByLabelText('Website');
    expect(input).toHaveAttribute('autocomplete', 'url');
    expect(input).toHaveAttribute('spellcheck', 'true');
  });

  it('derives name from the explicit id (the control is addressable by a stable name)', () => {
    render(<TextField id="company-name" label="Name" value="" onChange={() => {}} />);
    expect(screen.getByLabelText('Name')).toHaveAttribute('name', 'company-name');
  });

  it('derives name from the generated id when none is given, and an explicit name wins', () => {
    const { unmount } = render(<TextField label="Short name" value="" onChange={() => {}} />);
    const generated = screen.getByLabelText('Short name');
    expect(generated.getAttribute('name')).toBe(generated.id);
    unmount();

    render(<TextField id="company-short-name" name="shortName" label="Short name" value="" onChange={() => {}} />);
    expect(screen.getByLabelText('Short name')).toHaveAttribute('name', 'shortName');
  });

  it('NumberField is a named, unautofilled control (money is never a saved-profile value)', () => {
    render(<NumberField id="invoice-amount" label="Amount" value="" onChange={() => {}} />);
    const input = screen.getByLabelText('Amount');
    expect(input).toHaveAttribute('name', 'invoice-amount');
    expect(input).toHaveAttribute('autocomplete', 'off');
    expect(input).toHaveAttribute('inputmode', 'decimal');
  });

  it('TextArea is named and never autofilled', () => {
    render(<TextArea id="contact-notes" label="Notes" value="" onChange={() => {}} />);
    const area = screen.getByLabelText('Notes');
    expect(area).toHaveAttribute('name', 'contact-notes');
    expect(area).toHaveAttribute('autocomplete', 'off');
  });

  it('SelectField is named and never autofilled', () => {
    render(
      <SelectField
        id="contact-company"
        label="Company"
        value="c1"
        onChange={() => {}}
        options={[{ value: 'c1', label: 'Acme' }]}
      />,
    );
    const select = screen.getByLabelText('Company');
    expect(select).toHaveAttribute('name', 'contact-company');
    expect(select).toHaveAttribute('autocomplete', 'off');
  });
});

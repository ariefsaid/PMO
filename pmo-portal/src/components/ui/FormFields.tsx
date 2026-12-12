import type { TextFieldProps } from "@/src/components/blocks/fields/TextField";

// ---------------------------------------------------------------------------
// Shared form field primitives (crud-components §2.1 / §2.2). Strictly
// DESIGN.md-tokened: the `input` shell (background bg, 1px `input` border,
// `rounded-md`, 38px tall, 12px horizontal padding), the global `:focus-visible` ring,
// 14px/600 labels, the darkened-red AA error text, and
// the destructive-tinted error summary. None reinvents a native control.
//
// a11y (the single source of field accessibility): every field renders a
// visible <label htmlFor>, wires aria-required/aria-invalid/aria-describedby,
// and surfaces errors as role="alert" with a leading icon (state never by
// color alone). Read-only is rendered as a static value row by the caller, NOT
// as a greyed input — disabled here is a transient state only.
// ---------------------------------------------------------------------------

export { FieldError, FormErrorStrip, FormGrid, FormSection } from '@/src/components/blocks/form';
export type { FieldErrorProps, FormErrorStripProps, FormGridProps, FormSectionProps } from '@/src/components/blocks/form';

// eslint-disable-next-line react-refresh/only-export-components -- temporary re-export for the part moves (#3478)
export { FieldShell, formControlInvalid, compactControlShell, type FieldShellProps } from '@/src/components/blocks/form/FieldShell';

export { FileInput, type FileInputProps } from '@/src/components/blocks/FileInput';

// The numeric field joined the field blocks (#3478); kept here for the callers still on this path.
export { NumberField, type NumberFieldProps } from '@/src/components/blocks/fields/NumberField';

// ---- FormRow / FormGrid / FormSection -------------------------------------

export { FormActions, type FormActionsProps } from '@/src/components/blocks/form/FormActions';

export { TextField, type TextFieldProps } from '@/src/components/blocks/fields/TextField';
export { TextArea, type TextAreaProps } from '@/src/components/blocks/fields/TextArea';
export { SelectField, type SelectFieldProps, type SelectOption } from '@/src/components/blocks/fields/SelectField';

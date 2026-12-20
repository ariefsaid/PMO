import type { KeyboardEvent } from 'react';

// Enter in a single-line field otherwise activates the form's first submit button.
// Leave action buttons, receipt pickers, multiline notes and IME composition alone.
export function preventImplicitApproval(event: KeyboardEvent<HTMLFormElement>) {
  if (event.key !== 'Enter' || event.nativeEvent.isComposing || !(event.target instanceof HTMLInputElement)) return;
  if (['text', 'search', 'email', 'url', 'tel', 'password', 'number', 'date', 'month', 'week', 'time', 'datetime-local'].includes(event.target.type)) {
    event.preventDefault();
  }
}

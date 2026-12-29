import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { Drawer } from '../Drawer';
import { RecordMenu } from '../RecordMenu';
import { RowMenu } from '../table/RowMenu';

/**
 * A mouse press on a menu item in a drawer started the library's swipe, which captured the pointer: the browser then
 * sent the release and the click to the panel, and "Edit" did nothing (#3851). jsdom has no pointer capture, so the
 * test asks for the cause: the press must not capture the pointer. JOB-3851B proves the click in a browser.
 */
const proto = HTMLElement.prototype as unknown as { setPointerCapture?: (id: number) => void };
const original = proto.setPointerCapture;
afterEach(() => { proto.setPointerCapture = original; Reflect.deleteProperty(document, 'elementFromPoint'); });

it.each([
  ['row menu', (edit: () => void) => <RowMenu items={[{ label: 'Edit', onClick: edit }]} ariaLabel="Actions" />],
  ['record menu', (edit: () => void) => <RecordMenu items={[{ key: 'edit', label: 'Edit', onSelect: edit }]} ariaLabel="Actions" />],
])('leaves a mouse press on a %s item in a drawer to that item', async (_name, menu) => {
  const capture = vi.fn();
  proto.setPointerCapture = capture;
  const edit = vi.fn();
  render(<Drawer open title="Lines" onClose={vi.fn()}>{menu(edit)}</Drawer>);
  await userEvent.click(screen.getByRole('button', { name: 'Actions' }));
  const item = await screen.findByRole('menuitem', { name: 'Edit' });
  capture.mockClear();
  document.elementFromPoint = () => item;
  const press = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: 5, clientY: 5 });
  Object.assign(press, { pointerType: 'mouse', pointerId: 1 });
  act(() => { item.dispatchEvent(press); });
  expect(capture).not.toHaveBeenCalled();
  fireEvent.click(item);
  expect(edit).toHaveBeenCalledOnce();
});

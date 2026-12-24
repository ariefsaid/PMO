/** AC-3237 — the clock-in form: camera only inside the open form, photo before the slide, one send, a lost connection keeps the photo. */
import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AppError } from '@/src/lib/appError';

const h = vi.hoisted(() => ({ checkIn: vi.fn(), upload: vi.fn(), capture: vi.fn(), stop: vi.fn(), getUserMedia: vi.fn() }));
vi.mock('@/src/lib/repositories/phoneCheckIn', () => ({ phoneCheckInRepository: { checkIn: h.checkIn, uploadPhoto: h.upload } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
vi.mock('@/src/lib/selfie', async (orig) => ({ ...(await orig<typeof import('@/src/lib/selfie')>()), captureSelfie: h.capture }));
import ClockInForm from './ClockInForm';
import type { MyHomeWorkOrder } from '@/src/lib/repositories/myHome';

const wo: MyHomeWorkOrder = { work_order_id: 'w1', title: 'Slab works', project_name: 'Site A', crew_id: 'c1', crew_name: 'Crew 1', my_worker_id: 'pw1', is_controller: false, has_area: false };
const photo = () => new Blob(['x'], { type: 'image/jpeg' });
const onClose = vi.fn();
const onDone = vi.fn();
let client: QueryClient;

function mount(over: Partial<MyHomeWorkOrder> = {}) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><ToastProvider><ClockInForm workOrder={{ ...wo, ...over }} onClose={onClose} onDone={onDone} /></ToastProvider></QueryClientProvider>);
}
// jsdom has no layout: the slide track is 360 px wide, so the thumb travels 300 px.
const slideToEnd = () => {
  const thumb = screen.getByTestId('slide-thumb');
  fireEvent.pointerDown(thumb, { clientX: 0, pointerId: 1 });
  fireEvent.pointerMove(thumb, { clientX: 300, pointerId: 1 });
  fireEvent.pointerUp(thumb, { clientX: 300, pointerId: 1 });
};
const takePhoto = async () => { await screen.findByLabelText('Camera view'); await userEvent.click(screen.getByRole('button', { name: 'Take photo' })); await screen.findByAltText('Your photo'); };

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 360 });
  URL.createObjectURL = vi.fn(() => 'blob:photo'); URL.revokeObjectURL = vi.fn();
});
beforeEach(() => {
  vi.clearAllMocks();
  const track = { stop: h.stop };
  h.getUserMedia.mockResolvedValue({ getTracks: () => [track] });
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: h.getUserMedia } });
  h.capture.mockImplementation(async () => photo());
  h.upload.mockResolvedValue('o1/u1/p1.jpg');
  h.checkIn.mockResolvedValue({ status: 'recorded', outcome: 'no_area' });
});
afterEach(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, value: true }); });

describe('AC-3237 camera', () => {
  it('asks for the front camera only once the form is open, and stops every track on capture', async () => {
    mount();
    await waitFor(() => expect(h.getUserMedia).toHaveBeenCalledWith({ video: { facingMode: 'user' }, audio: false }));
    expect(h.getUserMedia).toHaveBeenCalledTimes(1);
    await takePhoto();
    expect(h.stop).toHaveBeenCalled();
  });
  it('stops the tracks when the form closes and when the page is hidden', async () => {
    const view = mount();
    await screen.findByRole('button', { name: 'Take photo' });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(h.stop).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    await userEvent.click(screen.getByRole('button', { name: 'Take photo' }));   // the view was stopped: this starts it again
    await screen.findByRole('button', { name: 'Take photo' });
    h.stop.mockClear();
    view.unmount();
    expect(h.stop).toHaveBeenCalled();
  });
  it('blocked camera says so, offers a new try, and the person can still send: it goes to the supervisor', async () => {
    h.getUserMedia.mockRejectedValueOnce(Object.assign(new Error('denied'), { name: 'NotAllowedError' }));
    mount();
    expect(await screen.findByTestId('camera-blocked')).toHaveTextContent('Without a photo, your supervisor has to approve this clock-in.');
    expect(screen.getByText('Slide to ask for approval')).toBeInTheDocument();
    slideToEnd();
    await waitFor(() => expect(h.checkIn).toHaveBeenCalledWith({ workOrderId: 'w1', crewId: 'c1', position: undefined, noPosition: false, photoPath: undefined }));
    expect(h.upload).not.toHaveBeenCalled();
  });
  it('"Try the camera again" asks once more', async () => {
    h.getUserMedia.mockRejectedValueOnce(new Error('denied'));
    mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Try the camera again' }));
    expect(await screen.findByRole('button', { name: 'Take photo' })).toBeInTheDocument();
    expect(h.getUserMedia).toHaveBeenCalledTimes(2);
  });
});

describe('AC-3237 slide', () => {
  it('is disabled with its reason until a photo exists, then names the result', async () => {
    mount();
    await screen.findByRole('button', { name: 'Take photo' });
    expect(screen.getByText('Take a photo first')).toBeInTheDocument();
    slideToEnd();
    expect(h.checkIn).not.toHaveBeenCalled();
    await takePhoto();
    expect(screen.queryByText('Take a photo first')).not.toBeInTheDocument();
    expect(screen.getByText('Slide to clock in')).toBeInTheDocument();
    expect(screen.getByText('Only your supervisor sees the photo. It is deleted after 90 days.')).toBeInTheDocument();
  });
  it('uploads the photo and sends its path; a double slide sends once', async () => {
    mount();
    await takePhoto();
    slideToEnd(); slideToEnd();
    await waitFor(() => expect(h.checkIn).toHaveBeenCalledTimes(1));
    expect(h.upload).toHaveBeenCalledTimes(1);
    expect(h.upload).toHaveBeenCalledWith(expect.any(Blob), { orgId: 'o1', userId: 'u1' });
    expect(h.checkIn).toHaveBeenCalledWith(expect.objectContaining({ workOrderId: 'w1', photoPath: 'o1/u1/p1.jpg' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ state: 'clocked_in' })));
  });
  it('"Cannot slide?" opens the confirm sheet, which sends once for a keyboard or screen reader', async () => {
    mount();
    await takePhoto();
    await userEvent.click(screen.getByRole('button', { name: 'Cannot slide?' }));
    expect(await screen.findByText('Record your clock-in now?')).toBeInTheDocument();
    expect(screen.getByText(/Slab works, at \d{1,2}:\d{2}, no check-in area\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    await waitFor(() => expect(h.checkIn).toHaveBeenCalledTimes(1));
    expect(h.checkIn).toHaveBeenCalledWith(expect.objectContaining({ photoPath: 'o1/u1/p1.jpg' }));
  });
  it('Retake replaces the photo and the next send uploads the new one', async () => {
    mount();
    await takePhoto();
    await userEvent.click(screen.getByRole('button', { name: 'Retake' }));
    await takePhoto();
    slideToEnd();
    await waitFor(() => expect(h.checkIn).toHaveBeenCalledTimes(1));
    expect(h.upload).toHaveBeenCalledTimes(1);
  });
});

describe('AC-3237 no connection', () => {
  it('keeps the photo, says the time is recorded when it is sent, and does not upload twice when only the clock-in failed', async () => {
    h.checkIn.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    mount();
    await takePhoto();
    slideToEnd();
    await waitFor(() => expect(screen.getByTestId('clock-in-position')).toHaveTextContent('No connection. Your photo is still here. The time is recorded when it is sent.'));
    expect(screen.getByAltText('Your photo')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send again' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(h.checkIn).toHaveBeenCalledTimes(2);
    expect(h.upload).toHaveBeenCalledTimes(1);
    expect(h.checkIn.mock.calls[1][0].photoPath).toBe('o1/u1/p1.jpg');
  });
  it('a failed upload keeps the photo and the next send uploads again', async () => {
    h.upload.mockRejectedValueOnce(new Error('Failed to fetch'));
    mount();
    await takePhoto();
    slideToEnd();
    await userEvent.click(await screen.findByRole('button', { name: 'Send again' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(h.upload).toHaveBeenCalledTimes(2);
  });
  it('after a lost reply the retry answers "photo already used": the form closes and the home is read again, with no error shown', async () => {
    h.checkIn.mockRejectedValueOnce(new AppError('PCI_PHOTO_USED: this photo is already used by a check-in', '23514'));
    mount();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await takePhoto();
    slideToEnd();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['my-home'] });
    expect(screen.queryByText(/already sent/i)).not.toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
  });
  it('another refusal is shown in plain words and the form stays open', async () => {
    h.checkIn.mockRejectedValueOnce(new AppError('PCI_REPORTED_ABSENT: reported absent today', '23514'));
    mount();
    await takePhoto();
    slideToEnd();
    await waitFor(() => expect(screen.getByTestId('clock-in-position')).toHaveTextContent('You told your crew leader you are not coming in today, so this clock-in is not recorded.'));
    expect(onClose).not.toHaveBeenCalled();
  });
});

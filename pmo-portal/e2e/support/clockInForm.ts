import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';

/**
 * The phone clock-in form (#3237) in a browser journey. No real camera: a canvas stream stands in for the front camera, so no launch
 * argument is needed. Call it on a context before the person's first page opens.
 */
export async function stubCamera(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640; canvas.height = 480;
      const g = canvas.getContext('2d')!;
      const paint = () => { g.fillStyle = '#8a93a6'; g.fillRect(0, 0, 640, 480); g.fillStyle = '#e8b53c'; g.fillRect(220, 90, 200, 120); g.fillStyle = '#6b7280'; g.fillRect(200, 220, 240, 260); };
      paint(); setInterval(paint, 100);
      return canvas.captureStream(10);
    };
  });
}

/** Drag the thumb of the slide to its end, as a finger does: the slide acts only then. */
export async function slideToEnd(page: Page): Promise<void> {
  const thumb = page.getByTestId('slide-thumb');
  const knob = (await thumb.boundingBox())!;
  const track = (await thumb.locator('..').boundingBox())!;
  const y = knob.y + knob.height / 2;
  await page.mouse.move(knob.x + knob.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width - knob.width / 2 - 2, y, { steps: 20 });
  await page.mouse.up();
}

/** Open the form from the card, take the photo, wait for the position when there is one to wait for, and slide. */
export async function clockInWithPhoto(page: Page, card: Locator): Promise<void> {
  await card.getByRole('button', { name: /^Clock in( again)?$/ }).click();
  const form = page.getByTestId('clock-in-form');
  await form.getByLabel('Camera view').waitFor();
  await form.getByRole('button', { name: 'Take photo' }).click();
  await expect(form.getByAltText('Your photo')).toBeVisible();
  await expect(page.getByTestId('clock-in-position')).not.toContainText('Reading your position');
  await slideToEnd(page);
}

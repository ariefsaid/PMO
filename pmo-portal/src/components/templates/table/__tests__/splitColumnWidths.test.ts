import { describe, expect, it } from 'vitest';
import { splitColumnWidths, type WidthTrack } from '../splitColumnWidths';

const total = (widths: number[]) => widths.reduce((sum, width) => sum + width, 0);
const figure = (least: number, preferred: number): WidthTrack => ({ least, natural: least, preferred, grows: false });

describe('splitColumnWidths', () => {
  it('gives spare width to the column whose text wraps, not to the first column', () => {
    const [person, , projects] = splitColumnWidths([
      { least: 240, preferred: 320, most: 640, natural: 140, grows: true },
      figure(120, 168),
      { least: 120, preferred: 190, natural: 560, grows: true },
      figure(96, 120),
      { least: 112, preferred: 140, most: 220, natural: 100, grows: false },
    ], 1112);
    expect(person).toBe(240);
    expect(projects).toBeGreaterThan(500);
  });

  it('fits a table whose least widths fit, by taking spare width back from figure columns', () => {
    const widths = splitColumnWidths([
      { least: 240, preferred: 320, natural: 300, grows: true },
      figure(90, 176), figure(150, 160), figure(100, 110), figure(110, 176),
    ], 760);
    expect(total(widths)).toBeLessThanOrEqual(760);
    [240, 90, 150, 100, 110].forEach((least, index) => expect(widths[index]).toBeGreaterThanOrEqual(least));
  });

  it('is wider than the space only when the least widths are', () => {
    expect(splitColumnWidths([figure(200, 300), figure(150, 300)], 300)).toEqual([200, 150]);
  });

  it('wraps text below its declared width when that makes the table fit, and only then', () => {
    const tracks: WidthTrack[] = [{ least: 145, squeezed: 125, preferred: 145, grows: true }, { least: 145, squeezed: 85, preferred: 145, grows: true }, figure(100, 100)];
    expect(splitColumnWidths(tracks, 350)).toEqual([135, 115, 100]);
    expect(splitColumnWidths(tracks, 300)).toEqual([145, 145, 100]);
  });

  it('uses all the space when no text wraps', () => {
    const widths = splitColumnWidths([
      { least: 240, preferred: 320, most: 640, natural: 150, grows: true },
      { least: 120, preferred: 190, natural: 130, grows: true },
      figure(80, 100),
    ], 1500);
    expect(total(widths)).toBeGreaterThan(1496);
    expect(total(widths)).toBeLessThanOrEqual(1500);
    expect(widths[1]).toBeGreaterThan(190);
  });

  it('brings long text down to two lines before another column takes its preferred width', () => {
    const [title, project] = splitColumnWidths([
      { least: 240, preferred: 320, most: 640, natural: 300, grows: true },
      { least: 120, preferred: 190, natural: 260, grows: true },
      { least: 140, preferred: 190, natural: 160, grows: true },
    ], 550);
    expect(project).toBeGreaterThanOrEqual(169);
    expect(title).toBeGreaterThanOrEqual(240);
  });

  it('lets text pass its most before width is left over', () => {
    expect(splitColumnWidths([{ least: 120, preferred: 200, natural: 100, grows: true }, { least: 120, preferred: 180, most: 200, natural: 280, grows: true }], 1000)[1]).toBeGreaterThanOrEqual(280);
  });

  it('keeps a width a person chose and a fixed column', () => {
    const widths = splitColumnWidths([
      { least: 120, preferred: 200, saved: 333, grows: true },
      { least: 60, most: 60, preferred: 60, grows: false },
      { least: 120, preferred: 200, grows: true },
    ], 1000);
    expect(widths.slice(0, 2)).toEqual([333, 60]);
    expect(widths[2]).toBe(607);
  });

  it('uses preferred widths while the space is unknown', () => {
    expect(splitColumnWidths([figure(90, 176), { least: 120, preferred: 900, most: 640, grows: true }])).toEqual([176, 640]);
  });
});

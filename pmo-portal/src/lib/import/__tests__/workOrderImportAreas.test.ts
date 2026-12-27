import { describe, expect, it, vi } from 'vitest';
vi.mock('@/src/lib/repositories', () => ({ repositories: { workOrder: { importBatch: vi.fn() } } }));
import { makeWorkOrderImportDescriptor } from '../workOrderDescriptor';

const deps = (areas: { id: string; code: string; name: string }[]) => ({
  projectId: 'p1', currency: 'IDR', areas, boqLines: [], existingReferences: async () => [] as string[],
});

describe('an area named by a name that two areas share is refused (REQ-19)', () => {
  const area = (areas: { id: string; code: string; name: string }[]) => makeWorkOrderImportDescriptor(deps(areas)).fields.find((f) => (f.key as string) === 'area')!;

  it('refuses a name that two areas have, and says to use the code', () => {
    const f = area([{ id: 'a1', code: 'N1', name: 'North' }, { id: 'a2', code: 'N2', name: 'North' }]);
    expect(f.validate('North')).toMatch(/more than one area/i);
    expect(f.validate('north')).toMatch(/code/i);
  });

  it('still reads either area by its code, and a name that only one area has', () => {
    const f = area([{ id: 'a1', code: 'N1', name: 'North' }, { id: 'a2', code: 'N2', name: 'North' }, { id: 'a3', code: 'S1', name: 'South' }]);
    expect(f.validate('N1')).toBeNull();
    expect(f.validate('N2')).toBeNull();
    expect(f.validate('South')).toBeNull();
  });

  it('writes the area of the code, never the last area of the name', () => {
    const d = makeWorkOrderImportDescriptor(deps([{ id: 'a1', code: 'N1', name: 'North' }, { id: 'a2', code: 'N2', name: 'North' }]));
    const cells = { title: 'T', orderValue: '1', taxTreatment: 'exclusive', area: 'N1' } as Record<string, string>;
    expect(d.toInput(cells).areaId).toBe('a1');
  });
});

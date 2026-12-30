import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { BahasaProvider } from '@/test/bahasa';
import { useSectionRefusal } from './useSectionRefusal';

const inBahasa = ({ children }: { children: ReactNode }) => <BahasaProvider namespaces={['workOrderSections']}>{children}</BahasaProvider>;
const sectionSave = (err: unknown) => renderHook(() => useSectionRefusal('section')).result.current(err);
const planSave = (err: unknown) => renderHook(() => useSectionRefusal()).result.current(err);

/** #2984: a reused section code is told apart by the call and its Postgres code, not by the name of the index. */
describe('useSectionRefusal', () => {
  it.each(['duplicate key value violates unique constraint "work_order_sections_code_uniq"', 'renamed'])('a reused code keeps its sentence: %s', (message) => {
    expect(sectionSave({ code: '23505', message })).toEqual({
      headline: 'That code is already used on this work order', detail: 'Codes stay reserved, even for archived sections. Choose another.',
    });
    expect(renderHook(() => useSectionRefusal('section'), { wrapper: inBahasa }).result.current({ code: '23505', message }).headline)
      .toBe('Kode itu sudah dipakai pada perintah kerja ini');
  });

  it('a duplicate on another section write is not called a reused code', () => {
    expect(planSave({ code: '23505', message: 'duplicate key value violates unique constraint "work_order_section_material_plan_one"' }).headline)
      .not.toMatch(/code is already used/);
  });

  it('a record that still points at the section reads the same on every write', () => {
    expect(planSave({ code: '23503', message: 'x' }).headline).toBe('In use');
    expect(sectionSave({ code: '23503', message: 'x' }).headline).toBe('In use');
  });
});

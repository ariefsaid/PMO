import { afterEach, describe, expect, it } from 'vitest';
import { findDropTarget, PointerTracker } from '../dropTarget';

describe('PointerTracker', () => {
  const pointer = new PointerTracker();
  afterEach(() => pointer.stop());

  it('#3707: gives the pointer on the screen, also when the page scrolls under a held task', () => {
    pointer.start(new MouseEvent('mousedown', { clientX: 10, clientY: 100 }));
    expect(pointer.point).toEqual({ x: 10, y: 100 });
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 12, clientY: 300 }));
    window.dispatchEvent(new Event('scroll'));
    expect(pointer.point).toEqual({ x: 12, y: 300 });
  });

  it('stops following the pointer when the task is let go', () => {
    pointer.start(new MouseEvent('mousedown', { clientX: 1, clientY: 1 }));
    pointer.stop();
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 50, clientY: 50 }));
    expect(pointer.point).toEqual({ x: 1, y: 1 });
  });
});

describe('findDropTarget on the Board', () => {
  afterEach(() => { document.body.innerHTML = ''; });
  // Three cards of 40 px with 8 px between them: a 0-40, b 48-88, c 96-136.
  const at = (y: number, active: string, nearest = true) => {
    document.body.innerHTML = '';
    ['a', 'b', 'c'].forEach((id, i) => {
      const card = document.createElement('div');
      card.setAttribute('data-drop-id', id);
      card.getBoundingClientRect = () => new DOMRect(0, i * 48, 200, 40);
      document.body.append(card);
    });
    document.elementsFromPoint = () => [];
    const hit = findDropTarget({ x: 100, y }, 'data-drop-id', active, () => 'To Do', nearest);
    return hit && [hit.anchorId, hit.edge];
  };

  it('#3707: a pointer in the gap between two cards lands beside the nearer one', () => {
    expect(at(43, 'c')).toEqual(['a', 'after']);
    expect(at(46, 'c')).toEqual(['b', 'before']);
  });
  it('#3707: a pointer below the last card lands after it', () => expect(at(400, 'a')).toEqual(['c', 'after']));
  it('gives no place next to the held card itself, or outside its own column', () => {
    expect(at(400, 'c')).toBeNull();
    expect(at(43, 'c', false)).toBeNull();
  });
});

describe('findDropTarget in the List with an open parent', () => {
  afterEach(() => { document.body.innerHTML = ''; });
  // Rows of 40 px: a 0-40, its subtasks a1 40-80 and a2 80-120, a deeper a2x 120-160, then b 160-200.
  const parents: Record<string, string | undefined> = { a1: 'a', a2: 'a', a2x: 'a2' };
  const rows = ['a', 'a1', 'a2', 'a2x', 'b'];
  const at = (y: number, active: string) => {
    document.body.innerHTML = '';
    const drawn = rows.map((id, i) => {
      const row = document.createElement('div');
      row.setAttribute('data-row-id', id);
      row.getBoundingClientRect = () => new DOMRect(0, i * 40, 200, 40);
      document.body.append(row);
      return row;
    });
    document.elementsFromPoint = () => [drawn[Math.floor(y / 40)]];
    const hit = findDropTarget({ x: 100, y }, 'data-row-id', active, (id) => parents[id] ?? 'top', false, (id) => parents[id]);
    return hit && [hit.anchorId, hit.edge, hit.top];
  };

  it('#3707: "after" an open parent is drawn below its last visible subtask', () => expect(at(30, 'b')).toEqual(['a', 'after', 160]));
  it('#3707: the lower half of the last subtask means the same place', () => expect(at(150, 'b')).toEqual(['a', 'after', 160]));
  it('gives no place in the middle of the subtasks, or under the held task\'s own branch', () => {
    expect(at(70, 'b')).toBeNull();
    expect(at(150, 'a')).toBeNull();
  });
  it('"before" a parent stays at its top', () => expect(at(5, 'b')).toEqual(['a', 'before', 0]));
});

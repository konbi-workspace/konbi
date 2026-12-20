import { describe, expect, it } from 'vitest';
import { orderLikeServer } from '@/stores/plugin-store';

describe('orderLikeServer', () => {
  const p = (id: string) => ({ id });
  it("puts server plugins in the server's order, local ones after", () => {
    const local = [p('drive'), p('mine'), p('photos'), p('tasks')];
    expect(orderLikeServer(local, ['contacts-crm', 'tasks', 'drive', 'photos']).map(x => x.id)).toEqual(['tasks', 'drive', 'photos', 'mine']);
  });
  it('keeps the same array when the order is already right', () => {
    const local = [p('tasks'), p('drive')];
    expect(orderLikeServer(local, ['tasks', 'drive'])).toBe(local);
  });
});

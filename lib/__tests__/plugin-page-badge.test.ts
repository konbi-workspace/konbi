import { describe, expect, it } from 'vitest';
import { checkPages } from '@/lib/plugin-sandbox/pages';

describe('plugin page badge', () => {
  it('keeps a positive count, drops 0', () => {
    expect(checkPages([{ id: 'tasks', title: 'Tasks', badge: 3 }])[0].badge).toBe(3);
    expect(checkPages([{ id: 'tasks', title: 'Tasks', badge: 0 }])[0]).not.toHaveProperty('badge');
  });
  it('refuses a bad count', () => {
    expect(() => checkPages([{ id: 'tasks', title: 'Tasks', badge: -1 }])).toThrow();
    expect(() => checkPages([{ id: 'tasks', title: 'Tasks', badge: 1.5 }])).toThrow();
  });
});

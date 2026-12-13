import { describe, expect, it } from 'vitest';
import { categoryMark } from '../src/ui/category-mark.js';

describe('a category in the menu', () => {
  it('has an icon by its name, else a folder, and a colour that stays', () => {
    expect(categoryMark('Sport').icon).toBe('trophy');
    expect(categoryMark('Technologie').icon).toBe('cpu');
    expect(categoryMark('Divers').icon).toBe('folder');
    expect(categoryMark('Divers').color).toBe(categoryMark('divers').color);
    expect(categoryMark('Sport').color).toContain('--color-');
  });
});

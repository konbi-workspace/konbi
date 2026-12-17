import { describe, expect, it } from 'vitest';
import { askSign, takeSign } from '../src/lib/pdf-sign-request.js';

describe('a Sign asked from the list', () => {
  it('is taken once, by the file it was asked for', () => {
    askSign('/a.pdf');
    expect(takeSign('/b.pdf')).toBe(false);
    expect(takeSign('/a.pdf')).toBe(true);
    expect(takeSign('/a.pdf')).toBe(false);
  });
});

// konbi: pages for Home's Administration section (`admin`, `link`).
import { describe, expect, it } from 'vitest';
import { checkPages } from '@/lib/plugin-sandbox/pages';

describe('admin pages', () => {
  it('are Home only, and may link to a console elsewhere', () => {
    const [mfa, console_] = checkPages([
      { id: 'mfa', title: 'Second factor', admin: true },
      { id: 'stalwart', title: 'Stalwart', admin: true, link: 'https://stalwart.example.com/' },
    ]);
    expect(mfa).toEqual({ id: 'mfa', title: 'Second factor', admin: true, homeOnly: true });
    expect(console_.link).toBe('https://stalwart.example.com/');
  });
  it('refuse a link that is not https, or on a page that is not an admin page', () => {
    expect(() => checkPages([{ id: 'a', title: 'A', admin: true, link: 'javascript:alert(1)' }])).toThrow();
    expect(() => checkPages([{ id: 'a', title: 'A', admin: true, link: 'http://x.example.com' }])).toThrow();
    expect(() => checkPages([{ id: 'a', title: 'A', link: 'https://x.example.com' }])).toThrow();
  });
});

import { describe, expect, it } from 'vitest';
import { isMeetingUrl, meetOrigin } from '../meetings';

describe('meetings', () => {
  it('takes an https server, as its origin', () => {
    expect(meetOrigin('https://meet.example.com:8443/')).toBe('https://meet.example.com:8443');
    expect(meetOrigin('http://meet.example.com')).toBeNull();
    expect(meetOrigin(undefined)).toBeNull();
  });
  it('opens that server’s meetings only', () => {
    const origin = 'https://meet.example.com:8443';
    expect(isMeetingUrl(`${origin}/salon-1?jwt=x`, origin)).toBe(true);
    for (const other of ['https://meet.example.com/salon-1', 'https://evil.example/https://meet.example.com:8443', 'javascript:alert(1)', 42]) {
      expect(isMeetingUrl(other, origin)).toBe(false);
    }
    expect(isMeetingUrl(`${origin}/a`, '')).toBe(false);
  });
});

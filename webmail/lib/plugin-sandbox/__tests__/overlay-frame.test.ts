import { afterEach, describe, expect, it } from 'vitest';
import { OverlayFrame, OVERLAY_SANDBOX, allowedOverlayUrl, checkOverlayRect } from '../overlay-frame';

describe('allowedOverlayUrl', () => {
  const origins = ['https://bullets.example.com'];
  it('takes an address on an origin the manifest names', () => {
    expect(allowedOverlayUrl('https://bullets.example.com/alice/', origins)).toBe('https://bullets.example.com/alice/');
    expect(allowedOverlayUrl('https://BULLETS.example.com/x', origins)).toBe('https://BULLETS.example.com/x');
  });
  it('refuses any other origin, scheme or value', () => {
    expect(allowedOverlayUrl('https://evil.example.com/', origins)).toBeNull();
    expect(allowedOverlayUrl('http://bullets.example.com/', origins)).toBeNull();
    expect(allowedOverlayUrl('javascript:alert(1)', origins)).toBeNull();
    expect(allowedOverlayUrl('https://bullets.example.com.evil.com/', origins)).toBeNull();
    expect(allowedOverlayUrl(42, origins)).toBeNull();
    expect(allowedOverlayUrl('https://bullets.example.com/', undefined)).toBeNull();
  });
});

describe('checkOverlayRect', () => {
  it('takes finite numbers', () => {
    expect(checkOverlayRect({ left: 0, top: 40, width: 300, height: 200 })).toEqual({ left: 0, top: 40, width: 300, height: 200 });
  });
  it('refuses missing, negative or non-finite sizes', () => {
    expect(checkOverlayRect(null)).toBeNull();
    expect(checkOverlayRect({ left: 0, top: 0, width: -1, height: 2 })).toBeNull();
    expect(checkOverlayRect({ left: 0, top: 0, width: Infinity, height: 2 })).toBeNull();
    expect(checkOverlayRect({ left: '0', top: 0, width: 1, height: 2 })).toBeNull();
  });
});

describe('OverlayFrame', () => {
  afterEach(() => { document.body.innerHTML = ''; });
  it('puts a sandboxed frame next to the plugin frame and removes it', () => {
    const host = document.createElement('iframe');
    document.body.appendChild(host);
    const overlay = new OverlayFrame(host, 'https://bullets.example.com/alice/', 'Bullets');
    expect(host.nextElementSibling).toBe(overlay.el);
    expect(overlay.el.getAttribute('sandbox')).toBe(OVERLAY_SANDBOX);
    expect(overlay.el.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(overlay.el.style.display).toBe('none');
    overlay.navigate('https://bullets.example.com/alice/index');
    expect(overlay.url).toBe('https://bullets.example.com/alice/index');
    overlay.destroy();
    expect(overlay.el.isConnected).toBe(false);
  });
});

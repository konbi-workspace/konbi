import { afterEach, describe, expect, it } from 'vitest';
import { applyHostSkin, scopeToKit } from '../theme-skin';
import { snapshotHostTheme } from '../host-theme';

const SKIN = 'body[data-theme-skin="s"] .bg-primary, .dark body[data-theme-skin="s"] [role="dialog"] { color: red !important; }'
  + '@media (min-width: 1px) { .rounded-md { border-radius: 1px; } }';

afterEach(() => {
  applyHostSkin(undefined);
  document.getElementById('active-theme-skin')?.remove();
  document.body.removeAttribute('data-theme-skin');
});

describe('a theme skin in a plugin frame', () => {
  it('narrows each selector to the UI kit, keeping pseudo-elements last', () => {
    expect(scopeToKit('.a:hover, [data-x="1,2"] .b:not(.c, .d)::before'))
      .toBe('.a:hover:where(.bk), [data-x="1,2"] .b:not(.c, .d):where(.bk)::before');
    expect(scopeToKit('.large\\:\\:x')).toBe('.large\\:\\:x:where(.bk)');
  });

  it('is applied, narrowed, and taken away again', () => {
    applyHostSkin({ id: 's', css: SKIN });
    const rules = () => (document.getElementById('__plugin_host_skin') as HTMLStyleElement).sheet!.cssRules;
    expect((rules()[0] as CSSStyleRule).selectorText).toContain('.bg-primary:where(.bk)');
    expect(((rules()[1] as CSSMediaRule).cssRules[0] as CSSStyleRule).selectorText).toBe('.rounded-md:where(.bk)');
    expect(document.body.getAttribute('data-theme-skin')).toBe('s');
    applyHostSkin({ id: 's', css: SKIN }); // again: not narrowed twice
    expect((rules()[1] as CSSMediaRule).cssRules[0].cssText.match(/:where/g)).toHaveLength(1);
    applyHostSkin(undefined);
    expect(document.getElementById('__plugin_host_skin')).toBeNull();
    expect(document.body.hasAttribute('data-theme-skin')).toBe(false);
  });

  it('is part of the theme sent to frames while the page wears one', () => {
    expect(snapshotHostTheme().skin).toBeUndefined();
    const style = document.createElement('style');
    style.id = 'active-theme-skin';
    style.textContent = SKIN;
    document.head.appendChild(style);
    document.body.setAttribute('data-theme-skin', 's');
    expect(snapshotHostTheme().skin).toEqual({ id: 's', css: SKIN });
  });
});

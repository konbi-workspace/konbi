// konbi: the host theme's skin inside a plugin frame.
//
// A skin restyles the app's components through their classes and roles
// (`.bg-primary.text-primary-foreground`, `[role="dialog"]`). In a plugin frame
// it applies to the UI kit's components only, which carry the `bk` class: a
// plugin's own markup may use the same roles for something else (a full-screen
// picture viewer is a dialog too) and must keep its look.

import type { ThemeSnapshot } from './host-theme';

const SKIN_STYLE_ID = '__plugin_host_skin';
const SKIN_ATTR = 'data-theme-skin';
const KIT_ONLY = ':where(.bk)';

/** The selector list with every selector narrowed to elements of the UI kit. */
export function scopeToKit(selectorList: string): string {
  const selectors: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < selectorList.length; i++) {
    const c = selectorList[i];
    if (c === '\\') i++;
    else if (quote) { if (c === quote) quote = ''; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) { selectors.push(selectorList.slice(start, i)); start = i + 1; }
  }
  selectors.push(selectorList.slice(start));
  return selectors.map((raw) => {
    const selector = raw.trim();
    // A pseudo-element has to stay last. (An escaped `\:` is part of a class name.)
    const pseudo = selector.search(/(?<!\\)::/);
    return pseudo < 0 ? selector + KIT_ONLY : selector.slice(0, pseudo) + KIT_ONLY + selector.slice(pseudo);
  }).join(', ');
}

function scopeRules(rules: CSSRuleList): void {
  for (const rule of Array.from(rules)) {
    if ('selectorText' in rule) {
      const styled = rule as CSSStyleRule;
      styled.selectorText = scopeToKit(styled.selectorText);
    } else if ('cssRules' in rule && !('name' in rule)) {
      // @media, @supports, @layer blocks; not @keyframes, whose rules have no selectors.
      scopeRules((rule as CSSGroupingRule).cssRules);
    }
  }
}

/** Applies the snapshot's skin to this frame, or takes the former one away. */
export function applyHostSkin(skin: ThemeSnapshot['skin']): void {
  let styleEl = document.getElementById(SKIN_STYLE_ID) as HTMLStyleElement | null;
  if (!skin) {
    styleEl?.remove();
    document.body.removeAttribute(SKIN_ATTR);
    return;
  }
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = SKIN_STYLE_ID;
    document.head.appendChild(styleEl);
  }
  // Unchanged text keeps the rules already narrowed.
  if (styleEl.textContent !== skin.css) {
    styleEl.textContent = skin.css;
    if (styleEl.sheet) scopeRules(styleEl.sheet.cssRules);
  }
  document.body.setAttribute(SKIN_ATTR, skin.id);
}

// Markdown to React elements, from marked's tokens. No HTML strings: Bulwark refuses
// plugins that set innerHTML, and building elements is safe by construction. Raw
// HTML in the Markdown shows as text; links only for http(s) and mailto.
import { createElement as h } from 'react';
import { Lexer } from 'marked';

const SAFE_URL = /^(https?:|mailto:|#)/i;
export const safeUrl = (u) => (SAFE_URL.test(String(u || '').trim()) ? String(u).trim() : null);

function inline(tokens = [], key = 'i') {
  return tokens.map((t, i) => {
    const k = `${key}.${i}`;
    switch (t.type) {
      case 'text': return t.tokens ? h('span', { key: k }, inline(t.tokens, k)) : t.text;
      case 'escape': return t.text;
      case 'strong': return h('strong', { key: k }, inline(t.tokens, k));
      case 'em': return h('em', { key: k }, inline(t.tokens, k));
      case 'del': return h('del', { key: k }, inline(t.tokens, k));
      case 'codespan': return h('code', { key: k }, decode(t.text));
      case 'br': return h('br', { key: k });
      case 'link': {
        const href = safeUrl(t.href);
        const kids = inline(t.tokens, k);
        return href ? h('a', { key: k, href, target: '_blank', rel: 'noopener noreferrer', title: t.title || undefined }, kids) : h('span', { key: k }, kids);
      }
      case 'image': {
        const src = safeUrl(t.href);
        return src && !src.startsWith('mailto:') ? h('img', { key: k, src, alt: t.text || '', title: t.title || undefined }) : (t.text || '');
      }
      case 'html': return t.text;   // shown, not interpreted
      default: return t.raw || '';
    }
  });
}

// marked keeps entities in codespan text (&amp; etc.); show the characters.
const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const decode = (s) => String(s).replace(/&(amp|lt|gt|quot|#39);/g, (m) => ENT[m]);

function block(tokens = [], key = 'b') {
  return tokens.map((t, i) => {
    const k = `${key}.${i}`;
    switch (t.type) {
      case 'space': return null;
      case 'heading': return h(`h${Math.min(6, Math.max(1, t.depth))}`, { key: k }, inline(t.tokens, k));
      case 'paragraph': return h('p', { key: k }, inline(t.tokens, k));
      case 'text': return h('p', { key: k }, t.tokens ? inline(t.tokens, k) : t.text);
      case 'code': return h('pre', { key: k }, h('code', { 'data-lang': t.lang || undefined }, t.text));
      case 'blockquote': return h('blockquote', { key: k }, block(t.tokens, k));
      case 'hr': return h('hr', { key: k });
      case 'html': return h('pre', { key: k }, t.text);
      case 'list': return h(t.ordered ? 'ol' : 'ul', { key: k, start: t.ordered && t.start !== 1 ? t.start : undefined },
        t.items.map((it, j) => h('li', { key: `${k}.${j}` },
          it.task ? h('input', { type: 'checkbox', checked: !!it.checked, readOnly: true, disabled: true, style: { marginInlineEnd: 6 } }) : null,
          ...(t.loose ? block(it.tokens, `${k}.${j}`) : it.tokens.map((c, n) => c.type === 'text' ? h('span', { key: n }, c.tokens ? inline(c.tokens, `${k}.${j}.${n}`) : c.text) : block([c], `${k}.${j}.${n}`))))));
      case 'table': return h('table', { key: k },
        h('thead', null, h('tr', null, t.header.map((c, j) => h('th', { key: j, style: { textAlign: t.align[j] || undefined } }, inline(c.tokens, `${k}.h${j}`))))),
        h('tbody', null, t.rows.map((r, n) => h('tr', { key: n }, r.map((c, j) => h('td', { key: j, style: { textAlign: t.align[j] || undefined } }, inline(c.tokens, `${k}.${n}.${j}`)))))));
      default: return t.raw ? h('p', { key: k }, t.raw) : null;
    }
  });
}

/** React elements for a Markdown text. */
export function markdownElements(text) {
  return block(Lexer.lex(String(text || ''), { gfm: true }));
}

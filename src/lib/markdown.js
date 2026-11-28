// Message formatting: Chatto's Markdown subset as React elements, never HTML strings
// (SPEC 6.5). The parser and its settings follow Chatto 0.6.0 (docs/fdr/FDR-032 there);
// every element and attribute here is chosen by this file, so message text can only
// ever become text, an allowed link address, or a diagram shown as an image.
import MarkdownIt from 'markdown-it';
import footnote from 'markdown-it-footnote';
import { createLowlight, common } from 'lowlight';
import { parse as parseDiagram, render as renderDiagram } from 'pele';
import { createElement as h, Fragment } from 'react';
import { emojiShortcodes } from '@chatto/client/messaging/emojiShortcodes';
import { messageTimestampTokenPattern, parseMessageTimestampToken } from '@chatto/client/messaging/timestampTokens';

export const LIMITS = { tableCells: 8192, highlight: 20_000, diagrams: 4, diagramSource: 10_000 };

const md = new MarkdownIt({ html: false, linkify: true, breaks: true });
md.disable(['lheading', 'hr', 'reference', 'image', 'html_inline', 'escape']);
md.use(footnote);
md.disable('footnote_inline');
md.linkify.set({ fuzzyEmail: false });
const lowlight = createLowlight(common);

const SAFE_LINK = /^(https?:\/\/|mailto:)/i;
// A bare word is a link only with "www." or a protocol, as in Chatto.
const AUTO_LINK = /^(www\.|https?:\/\/|mailto:)/i;
const ALIGN = /^text-align:(left|center|right)$/;

/** Flat markdown-it tokens (nesting 1 and -1) as a tree. */
function tree(tokens) {
  const root = { children: [] };
  const open = [root];
  for (const token of tokens) {
    if (token.nesting === 1) {
      const node = { token, children: [] };
      open.at(-1).children.push(node);
      open.push(node);
    } else if (token.nesting === -1) {
      if (open.length > 1) open.pop();
    } else {
      open.at(-1).children.push({ token, children: token.children ? tree(token.children) : [] });
    }
  }
  return root.children;
}

function withEmoji(text) {
  const out = [];
  let at = 0;
  for (const m of emojiShortcodes(text)) {
    if (m.resolution.kind !== 'unicode') continue;
    out.push(text.slice(at, m.start), m.resolution.emoji);
    at = m.end;
  }
  out.push(text.slice(at));
  return out.join('');
}

const MENTION = /(^|[^\p{L}\p{N}_.@-])@([\p{L}\p{N}_.-]*[\p{L}\p{N}_-])/gu;

/** A run of prose: timestamps in the reader's time, known @names marked, emoji. */
function prose(text, ctx) {
  const found = [];
  for (const m of text.matchAll(messageTimestampTokenPattern())) {
    const token = parseMessageTimestampToken(m[0]);
    if (token) found.push({ start: m.index, end: m.index + m[0].length, time: token.epochSeconds * 1000 });
  }
  if (ctx.isName) {
    for (const m of text.matchAll(MENTION)) {
      const start = m.index + m[1].length;
      if (ctx.isName(m[2])) found.push({ start, end: start + m[2].length + 1, name: m[2] });
    }
  }
  if (!found.length) return withEmoji(text);
  found.sort((a, b) => a.start - b.start);
  const out = [];
  let at = 0;
  for (const f of found) {
    if (f.start < at) continue;
    out.push(withEmoji(text.slice(at, f.start)));
    const key = `at-${f.start}`;
    if (f.name) out.push(h('span', { key, className: 'chat-mention' }, `@${f.name}`));
    else {
      const date = new Date(f.time);
      out.push(h('time', { key, className: 'chat-time', dateTime: date.toISOString() }, date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })));
    }
    at = f.end;
  }
  out.push(withEmoji(text.slice(at)));
  return h(Fragment, null, ...out);
}

/** Highlighter output (hast) as elements: spans with class names, and text. */
function highlighted(nodes) {
  return nodes.map((n, i) => (n.type === 'text' ? n.value
    : h('span', { key: i, className: [].concat(n.properties?.className ?? []).join(' ') }, highlighted(n.children ?? []))));
}

function codeBlock(source, language, key) {
  const code = source.replace(/\n$/, '');
  const known = language && code.length <= LIMITS.highlight && lowlight.registered(language);
  return h('pre', { key, 'data-language': language || 'text' },
    h('code', null, known ? highlighted(lowlight.highlight(language, code).children) : code));
}

/** The diagram as an SVG string, or null. Chatto's limits: no author configuration, bounded size. */
export function diagramSvg(source) {
  if (source.length > LIMITS.diagramSource || /^\s*---/u.test(source) || /%%\s*\{/u.test(source)) return null;
  try {
    const model = parseDiagram(source, { limit: LIMITS.diagramSource, maxEdges: 250 });
    const { svg, width, height } = renderDiagram(model, {
      links: false, images: false, limit: LIMITS.diagramSource, outputLimit: 500_000, maxEdges: 250,
      responsive: false, autoDirection: false, padding: 16, fontFamily: 'sans-serif',
    });
    return width > 0 && height > 0 && width <= 8192 && height <= 8192 && svg.length <= 500_000 ? svg : null;
  } catch { return null; }
}

function fence(token, key, ctx) {
  const language = (token.info.trim().toLowerCase().match(/^[a-z0-9+#_.-]+/) ?? [''])[0];
  if (language === 'mermaid' && ctx.diagrams < LIMITS.diagrams) {
    const svg = diagramSvg(token.content);
    if (svg) {
      ctx.diagrams += 1;
      // As an image, an SVG runs no script and loads nothing.
      return h('img', { key, 'data-testid': 'diagram', alt: 'Diagram', style: { maxWidth: '100%', maxHeight: 480, background: '#fff', borderRadius: 6 },
        src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` });
    }
  }
  return codeBlock(token.content, language, key);
}

function link(node, key, ctx) {
  const href = node.token.attrGet('href') ?? '';
  const children = render(node.children, ctx);
  const first = node.children[0]?.token.content ?? '';
  if (!SAFE_LINK.test(href) || (node.token.markup === 'linkify' && !AUTO_LINK.test(first))) return h(Fragment, { key }, children);
  // The plugin's frame can't open windows: Bulwark opens the address (and may ask first).
  const onClick = (e) => { e.preventDefault(); ctx.openLink?.(href); };
  return h('a', { key, href, rel: 'noopener noreferrer', target: '_blank', onClick, onAuxClick: onClick, title: href }, children);
}

const TAGS = {
  blockquote_open: 'blockquote', bullet_list_open: 'ul', list_item_open: 'li', em_open: 'em', s_open: 's',
  thead_open: 'thead', tbody_open: 'tbody', tr_open: 'tr', footnote_block_open: 'ol', footnote_open: 'li',
};

function element(node, key, ctx) {
  const { token } = node;
  const inside = () => render(node.children, ctx);
  switch (token.type) {
    case 'inline': return h(Fragment, { key }, inside());
    case 'text': case 'text_special': return h(Fragment, { key }, prose(token.content, ctx));
    case 'softbreak': case 'hardbreak': return h('br', { key });
    case 'paragraph_open': return token.hidden ? h(Fragment, { key }, inside()) : h('p', { key, style: { margin: '2px 0' } }, inside());
    case 'heading_open': return h(/^h[1-6]$/.test(token.tag) ? token.tag : 'h6', { key }, inside());
    case 'ordered_list_open': return h('ol', { key, start: Number(token.attrGet('start') ?? 1) }, inside());
    case 'strong_open': return h(token.markup === '__' ? 'u' : 'strong', { key }, inside());
    case 'table_open': return h('div', { key, style: { overflowX: 'auto' } }, h('table', null, inside()));
    case 'th_open': case 'td_open': {
      const align = (token.attrGet('style') ?? '').match(ALIGN)?.[1];
      return h(token.type === 'th_open' ? 'th' : 'td', { key, style: { border: '1px solid var(--color-border)', padding: '2px 8px', textAlign: align } }, inside());
    }
    case 'link_open': return link(node, key, ctx);
    case 'code_inline': return h('code', { key }, token.content);
    case 'code_block': return codeBlock(token.content, '', key);
    case 'fence': return fence(token, key, ctx);
    case 'footnote_ref': return h('sup', { key }, `[${token.meta.id + 1}]`);
    case 'footnote_anchor': return null;
    default:
      // A token this file doesn't know shows as its text.
      return TAGS[token.type] ? h(TAGS[token.type], { key }, inside()) : h(Fragment, { key }, token.content, inside());
  }
}

function render(nodes, ctx) { return nodes.map((n, i) => element(n, i, ctx)); }

/**
 * The elements for one message body. `openLink(address)` handles clicks on links;
 * `isName(name)` says which "@name"s are somebody.
 */
export function renderMessage(body, { openLink, isName } = {}) {
  const tokens = md.parse(String(body), {});
  let cells = 0;
  for (const t of tokens) if (t.type === 'td_open' || t.type === 'th_open') cells += 1;
  // A short message can stand for a huge table: show such a message as it was typed.
  if (cells > LIMITS.tableCells) return h('pre', { style: { whiteSpace: 'pre-wrap' } }, String(body));
  return h(Fragment, null, render(tree(tokens), { openLink, isName, diagrams: 0 }));
}

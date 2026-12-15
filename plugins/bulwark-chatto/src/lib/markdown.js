// Message formatting: Chatto's Markdown subset as React elements, never HTML strings
// (SPEC 6.5). The parser and its settings follow Chatto 0.6.0 (docs/fdr/FDR-032 there);
// every element and attribute here is chosen by this file, so message text can only
// ever become text, an allowed link address, or a picture shown as an image.
import { dateTimeLabel } from './timeline.js';
import MarkdownIt from 'markdown-it';
import footnote from 'markdown-it-footnote';
import { createLowlight, common } from 'lowlight';
import { parse as parseDiagram, render as renderDiagram } from 'pele';
import { createElement as h, Fragment, useEffect, useState } from 'react';
import { emojiShortcodes } from '@chatto/client/messaging/emojiShortcodes';
import { messageTimestampTokenPattern, parseMessageTimestampToken } from '@chatto/client/messaging/timestampTokens';
import { ANSI_LIMITS, ansiRows } from './ansi.js';
import { wordBoundaryEmphasis } from './emphasis.js';
import { SVG_LIMITS, cleanSvg } from './svg.js';
import { tr } from './i18n.js';

export const LIMITS = { tableCells: 8192, highlight: 20_000, diagrams: 4, diagramSource: 10_000 };

const md = new MarkdownIt({ html: false, linkify: true, breaks: true });
md.disable(['lheading', 'hr', 'reference', 'image', 'html_inline', 'escape']);
md.use(footnote);
md.disable('footnote_inline');
md.inline.ruler.before('emphasis', 'word_boundary_emphasis', wordBoundaryEmphasis);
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
function prose(written, ctx) {
  // Written as `&nbsp;`, long runs of them would make giant blank rows.
  const text = written.replace(/\u00a0/g, ' ');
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
      out.push(h('time', { key, className: 'chat-time', dateTime: date.toISOString() }, dateTimeLabel(date)));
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

/** An `ansi` block: its screen once the terminal has read it, its source until then. */
function AnsiArt({ source }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    let live = true;
    ansiRows(source).then((screen) => { if (live) setRows(screen); }, () => {});
    return () => { live = false; };
  }, [source]);
  if (!rows) return codeBlock(source, 'ansi');
  return h('pre', { className: 'chat-ansi', 'data-testid': 'ansi', tabIndex: 0, 'aria-label': tr('Terminal picture') },
    h('code', null, rows.map((runs, y) => h(Fragment, { key: y }, y ? '\n' : '', runs.map((run, i) => h('span', { key: i, style: run.style }, run.text))))));
}

// As an image, an SVG runs no script and loads nothing.
const picture = (key, kind, label, svg, style) => h('img', { key, 'data-testid': kind, alt: label, style, src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` });

function fence(token, key, ctx) {
  const language = (token.info.trim().toLowerCase().match(/^[a-z0-9+#_.-]+/) ?? [''])[0];
  if (language === 'mermaid' && ctx.diagrams < LIMITS.diagrams) {
    const svg = diagramSvg(token.content);
    if (svg) {
      ctx.diagrams += 1;
      return picture(key, 'diagram', tr('Diagram'), svg, { maxWidth: '100%', maxHeight: 480, background: '#fff', borderRadius: 6 });
    }
  }
  if (language === 'svg' && ctx.drawings < SVG_LIMITS.pictures) {
    const svg = cleanSvg(token.content, ctx.dom);
    if (svg) {
      ctx.drawings += 1;
      // See-through stays see-through.
      return picture(key, 'drawing', tr('Drawing'), svg, { display: 'block', width: '100%', maxWidth: 480, maxHeight: 480, objectFit: 'contain', objectPosition: 'left', margin: '6px 0' });
    }
  }
  if (language === 'ansi' && ctx.screens < ANSI_LIMITS.pictures && token.content.length <= ANSI_LIMITS.source) {
    ctx.screens += 1;
    return h(AnsiArt, { key, source: token.content });
  }
  return codeBlock(token.content, language, key);
}

function link(node, key, ctx) {
  let href = node.token.attrGet('href') ?? '';
  let inner = node.children;
  let after = '';
  // An address written as it is, not one behind words of the writer's.
  const bare = node.token.markup === 'linkify' || node.token.markup === 'autolink';
  if (node.token.markup === 'linkify') {
    const first = inner[0]?.token.content ?? '';
    if (!AUTO_LINK.test(first)) return h(Fragment, { key }, render(inner, ctx));
    // A colon right after an address is the sentence's.
    if (href.endsWith(':') && first.endsWith(':')) {
      href = href.slice(0, -1);
      inner = [{ ...inner[0], token: Object.assign(Object.create(inner[0].token), { content: first.slice(0, -1) }) }];
      after = ':';
    }
  }
  const place = ctx.entity?.(href);
  if (!place && !SAFE_LINK.test(href)) return h(Fragment, { key }, render(inner, ctx), after);
  // The plugin's frame can't open windows: Bulwark opens an address (and may ask first);
  // a place in Chat opens here.
  const onClick = (e) => { e.preventDefault(); if (place) place.open(); else ctx.openLink?.(href); };
  const address = place?.address ?? href;
  const pill = place && bare;
  return h(Fragment, { key },
    h('a', { href: address, rel: 'noopener noreferrer', target: '_blank', onClick, onAuxClick: onClick, title: address, ...(pill ? { className: 'chat-pill' } : {}) },
      ...(pill ? [place.icon, place.label] : render(inner, ctx))),
    after);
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
    // A wide table scrolls by itself, by keyboard too.
    case 'table_open': return h('div', { key, className: 'chat-table', tabIndex: 0 }, h('table', null, inside()));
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
 * `isName(name)` says which "@name"s are somebody; `entity(address)` gives, for a known
 * place in Chat, { label, icon, address, open() }. `dom` reads `svg` blocks.
 */
export function renderMessage(body, { openLink, isName, entity, dom = globalThis } = {}) {
  const tokens = md.parse(String(body), {});
  let cells = 0;
  for (const t of tokens) if (t.type === 'td_open' || t.type === 'th_open') cells += 1;
  // A short message can stand for a huge table: show such a message as it was typed.
  if (cells > LIMITS.tableCells) return h('pre', { style: { whiteSpace: 'pre-wrap' } }, String(body));
  return h(Fragment, null, render(tree(tokens), { openLink, isName, entity, dom, diagrams: 0, drawings: 0, screens: 0 }));
}

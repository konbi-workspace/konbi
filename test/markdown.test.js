import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { createElement } from 'react';
import { ANSI_LIMITS, ansiRows } from '../src/lib/ansi.js';
import { SVG_LIMITS, cleanSvg } from '../src/lib/svg.js';
import { LIMITS, diagramSvg, renderMessage } from '../src/lib/markdown.js';

const dom = new JSDOM('').window;
const html = (body, more) => renderToStaticMarkup(renderMessage(body, { dom, ...more }));
/** The tags in the output, and every attribute name used. */
const tags = (out) => [...out.matchAll(/<([a-z0-9]+)/g)].map((m) => m[1]);
const attributes = (out) => [...out.matchAll(/<[a-z0-9]+((?:\s+[a-zA-Z-]+="[^"]*")*)\s*\/?>/g)].flatMap((m) => [...m[1].matchAll(/([a-zA-Z-]+)=/g)].map((a) => a[1]));

describe('formatting', () => {
  it('keeps Chatto’s subset', () => {
    const out = html('# Title\n**bold** __under__ _em_ ~~gone~~ `code`\n\n> quote\n\n1. one\n\n| a | b |\n|:--|--:|\n| 1 | 2 |\n\nline\nbreak');
    for (const tag of ['h1', 'strong', 'u', 'em', 's', 'code', 'blockquote', 'ol', 'li', 'table', 'th', 'td', 'br']) expect(tags(out)).toContain(tag);
    expect(out).toContain('text-align:right');
  });
  it('turns shortcodes into emoji, outside code', () => {
    expect(html(':wave: `:wave:`')).toBe('<p style="margin:2px 0">👋 <code>:wave:</code></p>');
  });
  it('highlights code as elements', () => {
    const out = html('```js\nconst a = "<b>";\n```');
    expect(out).toContain('<span class="hljs-keyword">const</span>');
    expect(tags(out)).not.toContain('b');
  });
  it('shows horizontal rules, images and source HTML as text', () => {
    const out = html('---\n\n<hr>\n\n![x](https://example.com/x.png)');
    expect(tags(out)).not.toContain('hr');
    expect(tags(out)).not.toContain('img');
    expect(out).toContain('&lt;hr&gt;');
  });
  it('links only web and mail addresses', () => {
    expect(html('see https://example.com/a and www.example.com')).toContain('href="https://example.com/a"');
    expect(html('see www.example.com')).toContain('<a ');
    for (const body of ['example.com', 'me@example.com', 'file.md']) expect(tags(html(body))).not.toContain('a');
    expect(html('[mail](mailto:a@example.com)')).toContain('href="mailto:a@example.com"');
  });
});

describe('hostile messages', () => {
  const bodies = [
    '<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '<a href="javascript:alert(1)">x</a>',
    '[x](javascript:alert(1))', '[x](JAVASCRIPT:alert(1))', '[x](&#x6A;avascript:alert(1))', '[x](vbscript:x)', '[x](data:text/html,<script>)',
    '[x](/api/admin)', '[x](//evil.example)', '<javascript:alert(1)>', '[x](https://example.com "t\\" onmouseover=\\"alert(1)")',
    '```js"><img src=x onerror=alert(1)>\n</code></pre><script>alert(1)</script>\n```', '`</code><script>alert(1)</script>`',
    '| <img src=x> |\n|---|\n| <svg onload=alert(1)> |', 'a[^1]\n\n[^1]: <iframe src=x></iframe>',
  ];
  it.each(bodies)('stays harmless: %s', (body) => {
    const out = html(body);
    for (const tag of ['script', 'img', 'iframe', 'svg', 'object', 'embed', 'form', 'style']) expect(tags(out)).not.toContain(tag);
    for (const name of attributes(out)) expect(['href', 'rel', 'target', 'title', 'class', 'style', 'data-language', 'start', 'tabindex']).toContain(name);
    for (const [, href] of out.matchAll(/href="([^"]*)"/g)) expect(href).toMatch(/^(https?:\/\/|mailto:)/i);
  });
  it('shows an oversized table as typed', () => {
    const body = `${'|a'.repeat(100)}|\n${'|-'.repeat(100)}|\n${'|1|\n'.repeat(200)}`;
    expect(tags(html(body))).toEqual(['pre']);
  });
});

describe('finer rules', () => {
  const text = (body) => html(body).replace(/^<p[^>]*>|<\/p>$/g, '');
  it('marks text only at the edges of words', () => {
    for (const body of ['snake_case_name', '2*3*4', '¯\\_(ツ)_/¯', '*(x)*', 'a * b * c', '*...*']) expect(tags(html(body)), body).not.toContain('em');
    expect(text('_yes_ and *so*')).toBe('<em>yes</em> and <em>so</em>');
    expect(text('**bold**text')).toBe('<strong>bold</strong>text');
    expect(text('**word:** **next**')).toBe('<strong>word:</strong> <strong>next</strong>');
    expect(text('__under__')).toBe('<u>under</u>');
  });
  it('leaves a sentence’s colon outside an address', () => {
    const out = html('see https://example.com/a: yes');
    expect(out).toContain('href="https://example.com/a"');
    expect(out).toContain('>https://example.com/a</a>: yes');
  });
  it('lets a wide table scroll by itself', () => {
    expect(html('| a |\n|---|\n| 1 |')).toMatch(/^<div class="chat-table" tabindex="0"><table>/);
  });
});

describe('drawings', () => {
  const NS = 'xmlns="http://www.w3.org/2000/svg"';
  const block = (svg) => `\`\`\`svg\n${svg}\n\`\`\``;
  const picture = (svg) => decodeURIComponent(html(block(svg)).match(/src="data:image\/svg\+xml;charset=utf-8,([^"]*)"/)?.[1] ?? '');
  it('shows an svg block as an image', () => {
    const out = html(block(`<svg ${NS} viewBox="0 0 10 10"><rect width="5" height="5" fill="red"/><text x="1" y="9">hi</text></svg>`));
    expect(tags(out)).toEqual(['img']);
    expect(out).toContain('data-testid="drawing"');
  });
  it('keeps shapes, text and its own gradients only', () => {
    const svg = picture(`<svg ${NS} xmlns:x="http://www.w3.org/1999/xlink" onload="alert(1)"><script>alert(1)</script><style>*{x:y}</style><foreignObject/>
      <image href="https://evil.example/x"/><use x:href="#a"/><filter id="f"/><animate attributeName="x" dur="1s"/><a href="https://evil.example"><rect/></a>
      <defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient></defs><rect style="x:y" onclick="a()" fill="url(#g)" stroke="url(https://evil.example/s)"/>
      <circle r="2" fill="var(--x, url(https://evil.example))"/><!-- note --></svg>`);
    expect(svg).toContain('fill="url(#g)"');
    expect(svg).toContain('linearGradient');
    expect(svg).not.toMatch(/script|<style|foreignObject|<image|<use|<filter|<animate|<a[\s>]|onload|onclick|style=|evil|note/);
  });
  it('shows the source of what it won’t draw', () => {
    const deep = `<svg ${NS}>${'<g>'.repeat(SVG_LIMITS.depth)}${'</g>'.repeat(SVG_LIMITS.depth)}</svg>`;
    const many = `<svg ${NS}>${'<g/>'.repeat(SVG_LIMITS.elements)}</svg>`;
    const long = `<svg ${NS}><title>${'x'.repeat(SVG_LIMITS.source)}</title></svg>`;
    const bomb = `<!DOCTYPE svg [<!ENTITY a "aaaa">]><svg ${NS}><text>&a;</text></svg>`;
    for (const svg of [deep, many, long, bomb, '<svg', '<p>no</p>', '<svg/>']) expect(cleanSvg(svg, dom), svg.slice(0, 40)).toBeNull();
    expect(tags(html(block(bomb)))[0]).toBe('pre');
  });
  it('draws no more than its limit', () => {
    const out = html(Array(SVG_LIMITS.pictures + 2).fill(block(`<svg ${NS}/>`)).join('\n\n'));
    expect(tags(out).filter((t) => t === 'img')).toHaveLength(SVG_LIMITS.pictures);
  });
});

describe('terminal pictures', () => {
  it('reads the screen a terminal would end on', async () => {
    const rows = await ansiRows('\u001b[31mred\u001b[0m plain\nsecond\u001b[1;1HR');
    expect(rows).toHaveLength(2);
    expect(rows[0][0]).toMatchObject({ text: 'R', style: { color: '#aaaaaa' } });
    expect(rows[0][1]).toMatchObject({ text: 'ed', style: { color: '#aa0000' } });
    expect(rows[1].map((r) => r.text).join('').trimEnd()).toBe('second');
  });
  it('keeps colours to its own numbers, and refuses what is too long', async () => {
    const rows = await ansiRows('\u001b[38;2;1;2;3m\u001b[48;5;196mx\u001b]8;;https://evil.example\u0007link\u001b]8;;\u0007');
    expect(rows[0][0].style).toMatchObject({ color: '#010203', backgroundColor: 'rgb(255,0,0)' });
    expect(JSON.stringify(rows)).not.toContain('evil');
    await expect(ansiRows('x'.repeat(ANSI_LIMITS.source + 1))).rejects.toThrow();
  });
  it('shows the source until the screen is read', () => {
    expect(html('```ansi\n<b>x</b>\n```')).toBe('<pre data-language="ansi"><code>&lt;b&gt;x&lt;/b&gt;</code></pre>');
  });
});

describe('places in Chat', () => {
  const entity = (address) => (address.includes('/chat/-/') ? { address: 'https://chat.example/chat/-/x', icon: createElement('i'), label: 'general', open() {} } : null);
  it('draws a bare link as its name', () => {
    const out = html('see https://chat.example/chat/-/x now', { entity });
    expect(out).toContain('class="chat-pill"><i></i>general</a>');
  });
  it('keeps the writer’s own words, and opens root links to known places', () => {
    expect(html('[the room](https://chat.example/chat/-/x)', { entity })).toContain('>the room</a>');
    expect(html('[the room](/chat/-/x)', { entity })).toContain('href="https://chat.example/chat/-/x"');
    expect(tags(html('[admin](/api/admin)', { entity }))).not.toContain('a');
    expect(tags(html('`https://chat.example/chat/-/x`', { entity }))).not.toContain('a');
  });
});

describe('diagrams', () => {
  const flow = 'graph TD\n  A[Start] --> B[End]';
  it('shows a diagram as an image', () => {
    const out = html(`\`\`\`mermaid\n${flow}\n\`\`\``);
    expect(tags(out)).toEqual(['img']);
    expect(out).toContain('src="data:image/svg+xml;charset=utf-8,');
  });
  it('draws no more than its limit', () => {
    const out = html(Array(LIMITS.diagrams + 2).fill(`\`\`\`mermaid\n${flow}\n\`\`\``).join('\n\n'));
    expect(tags(out).filter((t) => t === 'img')).toHaveLength(LIMITS.diagrams);
  });
  it('carries no script or outside address, whatever the labels say', () => {
    const svg = diagramSvg('graph TD\n  A["<script>alert(1)</script><img src=https://evil.example/x>"] --> B\n  click A "https://evil.example" "x"');
    expect(svg).toContain('<svg');
    expect(svg).not.toMatch(/<script|<image|<img|<foreignObject|<a[\s>]|\son[a-z]+=\s*"|href=/i);
  });
  it('shows the source when it cannot or will not draw', () => {
    for (const bad of ['not a diagram at all', '%%{init: {}}%%\ngraph TD\n A-->B', '---\nconfig: {}\n---\ngraph TD\n A-->B']) {
      expect(diagramSvg(bad)).toBeNull();
      expect(tags(html(`\`\`\`mermaid\n${bad}\n\`\`\``))[0]).toBe('pre');
    }
  });
});

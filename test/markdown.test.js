import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { LIMITS, diagramSvg, renderMessage } from '../src/lib/markdown.js';

const html = (body) => renderToStaticMarkup(renderMessage(body));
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
    '| <img src=x> |\n|---|\n| <svg onload=alert(1)> |', 'a[^1]\n\n[^1]: <iframe src=x></iframe>', '```svg\n<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>\n```',
  ];
  it.each(bodies)('stays harmless: %s', (body) => {
    const out = html(body);
    for (const tag of ['script', 'img', 'iframe', 'svg', 'object', 'embed', 'form', 'style']) expect(tags(out)).not.toContain(tag);
    for (const name of attributes(out)) expect(['href', 'rel', 'target', 'title', 'class', 'style', 'data-language', 'start']).toContain(name);
    for (const [, href] of out.matchAll(/href="([^"]*)"/g)) expect(href).toMatch(/^(https?:\/\/|mailto:)/i);
  });
  it('shows an oversized table as typed', () => {
    const body = `${'|a'.repeat(100)}|\n${'|-'.repeat(100)}|\n${'|1|\n'.repeat(200)}`;
    expect(tags(html(body))).toEqual(['pre']);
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

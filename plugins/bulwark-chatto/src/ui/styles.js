// The look of a message's formatted text (lib/markdown.js), with the theme's tokens.
import { createElement as h } from 'react';
import { mix } from './parts.js';

const CSS = `.chat-body p{margin:0!important}.chat-body.is-edited>p:last-of-type{display:inline}.chat-body ol,.chat-body ul{margin:4px 0;padding-inline-start:22px;list-style:revert}
.chat-body pre{margin:6px 0;padding:10px 12px;border-radius:8px;background:${mix('--color-muted', 70)};overflow-x:auto;font-size:13px}
.chat-body code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace}.chat-body :not(pre)>code{padding:1px 5px;border-radius:4px;background:${mix('--color-muted', 80)};font-size:13px}.chat-body a{color:var(--color-primary)}
.chat-body .chat-table{margin:6px 0;max-width:100%;overflow-x:auto}.chat-body table{border-collapse:collapse;overflow-wrap:normal;word-break:normal}.chat-body th,.chat-body td{border:1px solid var(--color-border);padding:4px 8px}
.chat-body blockquote{margin:4px 0;padding-inline-start:10px;border-inline-start:3px solid var(--color-border);color:var(--color-muted-foreground)}
.chat-body .chat-mention{padding:0 3px;border-radius:4px;background:${mix('--color-primary', 12)};color:var(--color-primary);font-weight:500}
.chat-body a.chat-pill{display:inline-flex;align-items:center;gap:3px;max-width:100%;overflow:hidden;vertical-align:bottom;padding:0 6px 0 4px;border-radius:4px;background:${mix('--color-primary', 12)};font-weight:500;text-decoration:none;white-space:nowrap}
.chat-body a.chat-pill:hover{background:${mix('--color-primary', 20)}}
.chat-body pre.chat-ansi{background:#000;color:#aaa;line-height:1.25}
.chat-body .chat-time{padding:0 4px;border-radius:4px;background:${mix('--color-muted', 80)}}
.chat-wall{background-color:color-mix(in srgb,var(--color-muted) 60%,var(--color-background));background-image:radial-gradient(color-mix(in srgb,var(--color-muted-foreground) 14%,transparent) 1px,transparent 1.5px);background-size:18px 18px}
.chat-body img{max-width:100%}.chat-body .hljs-keyword,.chat-body .hljs-selector-class{color:var(--color-primary)}
.chat-body .hljs-number,.chat-body .hljs-string{color:var(--color-success)}.chat-body .hljs-comment{color:var(--color-muted-foreground)}`;

// For the holidays (1 December to 6 January) small flakes take the place of the wall's dots. Their
// grey is translucent so that it reads on a light and on a dark theme.
const flake = (x, y, r) => `M${x - r} ${y}h${2 * r}M${x - r / 2} ${y - r * 0.87}l${r} ${r * 1.74}M${x + r / 2} ${y - r * 0.87}l${-r} ${r * 1.74}`;
const tile = `<svg xmlns='http://www.w3.org/2000/svg' width='72' height='72'><path d='${flake(13, 14, 4)}${flake(49, 33, 3)}${flake(25, 57, 2.5)}' fill='none' stroke='#8b95a7' stroke-opacity='.4' stroke-linecap='round'/></svg>`;
export const holidays = (date = new Date()) => date.getMonth() === 11 || (date.getMonth() === 0 && date.getDate() <= 6);
export const snow = (date) => (holidays(date) ? { backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(tile)}")`, backgroundSize: '72px 72px' } : null);

export const MessageStyles = () => h('style', null, CSS);

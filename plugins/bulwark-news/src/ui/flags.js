// Small flags for languages, drawn here: Windows shows no flag emoji.
import { createElement as h } from 'react';

const rect = (x, y, width, height, fill) => h('rect', { key: `${x}-${y}-${width}-${height}`, x, y, width, height, fill });
const rows = (...colours) => colours.map((c, i) => rect(0, (i * 12) / colours.length, 18, 12 / colours.length, c));
const columns = (...colours) => colours.map((c, i) => rect((i * 18) / colours.length, 0, 18 / colours.length, 12, c));
const path = (d, stroke, width) => h('path', { key: `${d}-${width}`, d, stroke, strokeWidth: width, fill: 'none' });

const FLAGS = {
  fr: columns('#0055a4', '#fff', '#ef4135'),
  de: rows('#111', '#dd0000', '#ffce00'),
  it: columns('#009246', '#fff', '#ce2b37'),
  nl: rows('#ae1c28', '#fff', '#21468b'),
  es: [rect(0, 0, 18, 12, '#aa151b'), rect(0, 3, 18, 6, '#f1bf00')],
  pt: [rect(0, 0, 18, 12, '#da291c'), rect(0, 0, 7, 12, '#046a38'), h('circle', { key: 'o', cx: 7, cy: 6, r: 2.4, fill: '#ffe900' })],
  ja: [rect(0, 0, 18, 12, '#fff'), h('circle', { key: 'o', cx: 9, cy: 6, r: 3.6, fill: '#bc002d' })],
  en: [rect(0, 0, 18, 12, '#012169'), path('M0 0L18 12M18 0L0 12', '#fff', 2.4), path('M0 0L18 12M18 0L0 12', '#c8102e', 1),
    path('M9 0V12M0 6H18', '#fff', 4), path('M9 0V12M0 6H18', '#c8102e', 2.4)],
};

/** A language's name, in the webmail's language. */
export function languageName(code, locale) {
  try { return new Intl.DisplayNames([locale || 'en'], { type: 'language' }).of(code) ?? code; } catch { return code; }
}

/** Nothing for a language that is not known or has no flag here. */
export function Flag({ lang, locale }) {
  if (!FLAGS[lang]) return null;
  const name = languageName(lang, locale);
  return h('svg', {
    viewBox: '0 0 18 12', width: 15, height: 10, role: 'img', 'aria-label': name, 'data-lang': lang,
    style: { display: 'inline-block', flex: 'none', verticalAlign: '-1px', marginInlineEnd: 5, borderRadius: 2, boxShadow: '0 0 0 1px color-mix(in srgb, currentColor 22%, transparent)' },
  }, h('title', null, name), FLAGS[lang]);
}

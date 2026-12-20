// What this app stands on: the free software behind it, with its licence and source.
import { createElement as h } from 'react';
import { Button, Section, SettingRow } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { CREDITS } from '../lib/credits.js';

const WORDS = {
  en: { title: 'Credits', intro: 'This app is built on free software. Each belongs to its authors; konbi is not affiliated with or endorsed by them.', source: 'Source' },
  fr: { title: 'Crédits', intro: 'Cette application repose sur des logiciels libres. Chacun appartient à ses auteurs ; konbi n’est ni affilié à eux ni approuvé par eux.', source: 'Code source' },
  de: { title: 'Mitwirkende', intro: 'Diese App baut auf freier Software auf. Jede gehört ihren Urhebern; konbi ist weder mit ihnen verbunden noch von ihnen empfohlen.', source: 'Quellcode' },
};

export function Credits({ api }) {
  const code = String(api.i18n.getLocale?.() ?? api.i18n.locale ?? 'en').slice(0, 2);
  const lang = WORDS[code] ? code : 'en';
  const words = WORDS[lang];
  // The same margins as the sections above it.
  return h('div', { 'data-testid': 'credits', style: { padding: '0 16px 24px', maxWidth: 560, boxSizing: 'border-box' } },
    h(Section, { title: words.title, description: words.intro },
      CREDITS.map(([name, licence, url, role]) => h(SettingRow, {
        key: name, label: name, description: `${role[lang === 'fr' ? 1 : lang === 'de' ? 2 : 0]} · ${licence}`,
      }, url ? h(Button, { variant: 'ghost', size: 'sm', icon: 'external-link', onClick: () => void api.ui.openExternalUrl(url) }, words.source) : null))));
}

/** A settings page with the credits under what it already shows. */
export const withCredits = (Page) => function PageWithCredits(props) {
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 24 } },
    Page ? h(Page, props) : null,
    h(Credits, { api: getApi() }));
};

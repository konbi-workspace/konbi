// Tags for Bulwark (konbi): the tags of Drive beside every app, with what carries them, and a
// tag on the mail that is open. See README.md.
import { getApi, setApi } from './lib/host.js';
import { TagsPanel } from './ui/panel.js';
import { TagsPage } from './ui/page.js';
import { EventDetailTags, EventFormTags, PENDING } from './ui/event-tags.js';

const OPEN = 'openMail';                                   // the mail open in Mail, for the panel's frame

export async function activate(api) {
  setApi(api);
  await api.storage.remove(OPEN);
  // The app of its own: every tag, with what carries it in each app.
  await api.ui.setPages([{ id: 'tags', title: getApi().i18n.t('panel.title'), icon: 'tags', keepAlive: true }]);
  await api.ui.setSidePanel({ title: getApi().i18n.t('panel.title'), icon: 'tags' });
}

export const hooks = {
  // What was chosen in the event's form goes into its save.
  onCalendarEventFormSave: async (patch, event) => {
    const kept = await getApi().storage.get(PENDING);
    if (!kept || (kept.uid && kept.uid !== event?.uid)) return undefined;
    await getApi().storage.remove(PENDING);
    return { ...patch, keywords: kept.set };
  },
  onEmailOpen: (email) => getApi().storage.set(OPEN, { id: email.id, accountId: email.accountId, subject: String(email.subject || '').slice(0, 200) }),
  onEmailClose: () => getApi().storage.remove(OPEN),
};

export const slots = {
  'calendar-event-detail': { component: EventDetailTags },
  'calendar-event-form': { component: EventFormTags },
  'app-page': { component: TagsPage, fill: true },
  'side-panel': { component: TagsPanel, fill: true },          // beside Mail and the apps' pages
  'app-side-panel': { component: TagsPanel, fill: true },      // beside Calendar, Contacts, Files, Settings
};

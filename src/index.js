// Tags for Bulwark (konbi): the Tags app gathers what carries each tag, in every app; tags are
// also chosen in the calendar. See README.md.
import { getApi, setApi } from './lib/host.js';
import { TagsPage } from './ui/page.js';
import { EventDetailTags, EventFormTags, PENDING } from './ui/event-tags.js';

export async function activate(api) {
  setApi(api);
  // The app of its own: every tag, with what carries it in each app.
  await api.ui.setPages([{ id: 'tags', title: getApi().i18n.t('panel.title'), icon: 'tags', keepAlive: true }]);
}

export const hooks = {
  // What was chosen in the event's form goes into its save.
  onCalendarEventFormSave: async (patch, event) => {
    const kept = await getApi().storage.get(PENDING);
    if (!kept || (kept.uid && kept.uid !== event?.uid)) return undefined;
    await getApi().storage.remove(PENDING);
    return { ...patch, keywords: kept.set };
  },
};

export const slots = {
  'calendar-event-detail': { component: EventDetailTags },
  'calendar-event-form': { component: EventFormTags },
  'app-page': { component: TagsPage, fill: true },
};

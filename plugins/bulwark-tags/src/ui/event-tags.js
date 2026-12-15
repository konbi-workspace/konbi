// Tags inside an event: in its details a press applies at once; in the form (new or edited event)
// the choice goes with the save, and Cancel drops it.
import { createElement as h, useEffect, useState } from 'react';
import { getApi } from '../lib/host.js';
import { tagService } from '../lib/service.js';
import { labelId } from '../lib/mail.js';
import { setOnEvent } from '../lib/events.js';
import { Chips } from './panel.js';

export const PENDING = 'formTags';                 // the form's choice, for the save

function useTags(api) {
  const [tags, setTags] = useState([]);
  useEffect(() => { void tagService(api).then((s) => s?.list()).then((r) => setTags(r?.tags ?? []), () => {}); }, [api]);
  return tags;
}

function EventTags({ event, form }) {
  const api = getApi();
  const t = api.i18n.t;
  const tags = useTags(api);
  const [keys, setKeys] = useState(event?.keywords || []);
  const [chosen, setChosen] = useState({});
  useEffect(() => { setKeys(event?.keywords || []); }, [event?.id]);
  useEffect(() => { setChosen({}); if (form) void api.storage.remove(PENDING); }, [event?.id, form]);
  if (!event || !tags.length) return null;
  const on = (tag) => chosen[labelId(tag)] ?? keys.includes(labelId(tag));
  const toggle = async (tag) => {
    const id = labelId(tag);
    const next = !on(tag);
    if (form) {
      const all = { ...chosen, [id]: next };
      setChosen(all);
      await api.storage.set(PENDING, { uid: event.uid || '', set: Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v ? true : null])) });
      return;
    }
    try {
      await setOnEvent(api, event.id, tag, next);
      setKeys((now) => (next ? [...now, id] : now.filter((k) => k !== id)));
    } catch { api.toast.error(t('panel.failed')); }
  };
  return h(Chips, { testid: 'event-tags', caption: t('panel.title'), tags, on, toggle });
}

export const EventDetailTags = ({ event }) => h(EventTags, { event, form: false });
export const EventFormTags = ({ event }) => h(EventTags, { event, form: true });

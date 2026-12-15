// "Share with people…" (SPEC F34): who has this folder, and who gets it next. One click on a
// person or group of the directory gives them the folder with the right chosen above.

import { createElement as h, useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Checkbox, DialogButtons, EmptyState, Icon, List, ListRow, Loading, RowAction, SearchInput, Segmented, Select, Stack, Text } from '@plugin-host/ui';
import { projectsClient } from '../lib/projects.js';
import { RIGHTS, reasonText } from '../lib/sharing.js';

const key = (m) => `${m.type}:${m.id}`;

/** The people and groups with the folder `path` (mine), or the share `id` given to me and that I may share on. */
export function PeopleDialog({ api, onResult, path, name, id = null }) {
  const t = api.i18n.t;
  const [service, setService] = useState(undefined);
  const [share, setShare] = useState(undefined);       // {id, members, owner?} | null: not shared yet
  const [right, setRight] = useState('rw');
  const [on, setOn] = useState(false);
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [changed, setChanged] = useState(false);

  const load = useCallback(async (s) => {
    const all = await s.shares();
    const mine = id ? all.received.find((r) => r.id === id) : all.owned.find((o) => o.path === path);
    setShare(mine ? { id: mine.id, members: mine.members || [], lost: mine.lost, owner: !id, right: mine.right } : null);
  }, [id, path]);
  useEffect(() => {
    projectsClient(api).then(async (s) => {
      setService(s);
      if (s) await load(s).catch(() => { setShare(null); setMessage({ tone: 'danger', text: t('people.error.other') }); });
    }, () => setService(null));
  }, []);
  // The directory, as typed: a short wait, then the service.
  useEffect(() => {
    if (!service) return undefined;
    let live = true;
    const wait = setTimeout(() => {
      service.sharePeople(q.trim()).then((list) => { if (live) setFound(Array.isArray(list) ? list : []); }, () => { if (live) setFound([]); });
    }, q ? 250 : 0);
    return () => { live = false; clearTimeout(wait); };
  }, [service, q]);

  const members = share?.members || [];
  const have = useMemo(() => new Set(members.map(key)), [members]);
  const owner = share ? share.owner : true;
  const top = owner ? 'rw' : share?.right;                        // never more than one has
  const grant = (m, more = {}) => ({ type: m.type, id: m.id, right: more.right ?? right, share: more.share ?? (owner && on) });

  const run = async (act) => {
    if (busy) return;
    setBusy(true); setMessage(null);
    try {
      const out = await act();
      if (out?.error) setMessage({ tone: 'danger', text: reasonText(t, out.error) });
      else { setChanged(true); await load(service); }
    } catch { setMessage({ tone: 'danger', text: t('people.error.other') }); }
    finally { setBusy(false); }
  };
  const add = (m, more) => run(() => (share ? service.shareAdd(share.id, [grant(m, more)]) : service.shareFolder(path, [grant(m, more)])));
  const take = (m) => run(() => service.unshare(share.id, key(m)));

  if (service === undefined || share === undefined) return h(Loading, null);
  if (!service) return h(Alert, { tone: 'warning' }, t('people.unavailable'));

  const rightOptions = RIGHTS.filter((r) => r === 'r' || top === 'rw').map((r) => ({ value: r, label: t(`people.right.${r}`) }));
  const picks = found.filter((c) => !have.has(key(c)));
  const row = (m) => h(ListRow, {
    key: key(m), title: m.name, icon: h(Icon, { name: m.type === 'group' ? 'users' : 'user' }),
    subtitle: [t(`people.right.${m.right}`), m.share ? t('people.mayShare') : null].filter(Boolean).join(' · '),
    actions: [
      h(Select, { key: 'right', 'aria-label': t('people.changeRight', { name: m.name }), value: m.right, options: rightOptions, disabled: busy,
        onChange: (value) => void add(m, { right: value, share: m.share }) }),
      h(RowAction, { key: 'take', icon: 'x', label: t('people.take', { name: m.name }), danger: true, onClick: () => void take(m) }),
    ],
  });
  return h(Stack, { gap: 4 },
    h(Text, { size: 'sm', tone: 'muted' }, t(owner ? 'people.intro' : 'people.introOn', { name })),
    share?.lost ? h(Alert, { tone: 'warning' }, t('people.lost')) : null,
    members.length ? h(List, { label: t('people.have') }, members.map(row)) : h(EmptyState, { icon: 'users', title: t('people.none'), description: t('people.noneHint') }),
    h(Stack, { gap: 2 },
      h(Segmented, { label: t('people.rightLabel'), value: right, onChange: setRight, options: rightOptions }),
      owner ? h(Checkbox, { checked: on, onChange: setOn, label: t('people.mayShare'), hint: t('people.mayShareHint') }) : null,
      h(SearchInput, { value: q, onChange: setQ, placeholder: t('people.search'), label: t('people.search') }),
      picks.length ? h(List, { label: t('people.add') }, picks.map((c) => h(ListRow, {
        key: key(c), title: c.name, subtitle: c.type === 'group' ? t('people.group') : c.id, icon: h(Icon, { name: c.type === 'group' ? 'users' : 'user' }),
        onClick: () => { if (!busy) void add(c); }, actions: h(RowAction, { icon: 'user-plus', label: t('people.give', { name: c.name }), onClick: () => { if (!busy) void add(c); } }),
      }))) : h(Text, { size: 'sm', tone: 'muted' }, t(q ? 'people.nobody' : 'people.nobodyElse'))),
    message ? h(Alert, { tone: message.tone }, message.text) : null,
    h(DialogButtons, { buttons: [{ id: 'close', label: t('common.close'), variant: 'primary' }], onClick: () => onResult(changed ? { changed: true } : null) }));
}

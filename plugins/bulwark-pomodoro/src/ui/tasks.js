// The person's open tasks, to pick the one worked on: used by the Timer and Focus tabs.
import { createElement as h, useEffect, useState } from 'react';
import { Button, Loading } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { card, small } from './parts.js';

export function TaskList({ choose, last }) {
  const api = getApi();
  const t = api.i18n.t;
  const [tasks, setTasks] = useState('loading');
  useEffect(() => {
    let gone = false;
    api.tasks.list().then((list) => { if (!gone) setTasks(list); }, () => { if (!gone) setTasks('failed'); });
    return () => { gone = true; };
  }, [api]);
  return h('div', { style: { ...card, padding: 8, display: 'flex', flexDirection: 'column', gap: 2, maxHeight: 320, overflowY: 'auto' } },
    tasks === 'loading' ? h(Loading) : tasks === 'failed' ? h('div', { style: { ...small, padding: 8 } }, t('task.failed'))
      : tasks.length === 0 ? h('div', { style: { ...small, padding: 8 } }, t('task.none'))
        : tasks.map((task) => h(Button, { key: task.id, variant: 'ghost', style: { justifyContent: 'flex-start', height: 'auto', minHeight: 36, textAlign: 'start', whiteSpace: 'normal' }, onClick: () => choose(task) }, task.title || t('task.untitled'))),
    last);
}

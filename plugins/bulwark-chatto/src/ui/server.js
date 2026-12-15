// The signed-in server of a frame that shows Chat: its page, and its settings.
import { createElement as h, useEffect, useState } from 'react';
import { Button, EmptyState } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { openSession, signedIn } from '../lib/session.js';
import { conversationServices } from '../lib/services.js';
import { tr } from '../lib/i18n.js';

const PROBLEMS = {
  'no-access': { icon: 'lock', title: tr('Chat isn’t available'), description: tr('Your account may not have Chat, or the service can’t be reached. Try again in a minute.') },
  unreachable: { icon: 'plug-connected-x', title: tr('Chat can’t be reached'), description: tr('The server didn’t answer. Your messages are safe.') },
  ended: { icon: 'lock', title: tr('Chat isn’t available for your account'), description: tr('You were signed out of Chat.') },
};

/** The signed-in server, or what is wrong, and a way to try again. */
export function useServer() {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ server: null, problem: null });
  useEffect(() => {
    let live = true;
    let stop = () => {};
    setState({ server: null, problem: null });
    (async () => {
      const { server, ...session } = await openSession(getApi());
      stop = server.onSessionEnded(() => live && setState({ server: null, problem: 'ended' }));
      await signedIn(server);
      const services = conversationServices(server, { storage: getApi().storage, ...session });
      if (live) setState({ server, services, problem: null });
    })().catch((error) => { if (live) setState({ server: null, problem: error?.message === 'no-access' ? 'no-access' : 'unreachable' }); });
    return () => { live = false; stop(); };
  }, [attempt]);
  return { ...state, retry: () => setAttempt((n) => n + 1) };
}

/** In place of the page, when there is no server to show. */
export function Problem({ problem, retry }) {
  return h('div', { 'data-testid': 'problem', style: { display: 'flex', height: '100%', minHeight: 240, alignItems: 'center', justifyContent: 'center' } },
    h(EmptyState, { ...PROBLEMS[problem], actions: h(Button, { icon: 'refresh', onClick: retry }, tr('Retry')) }));
}

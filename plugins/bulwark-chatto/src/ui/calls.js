// Calls on Chat's screens (SPEC 7.1): the bar under a room's header, and what the webmail
// says about the call it is in.
import { createElement as h, useCallback, useEffect, useState } from 'react';
import { BarButton, Button, InfoBar, Section } from '@plugin-host/ui';
import { NO_CALLS, callState, callTitle, joinCall } from '../lib/calls.js';
import { getApi } from '../lib/host.js';
import { tr } from '../lib/i18n.js';

const CHECK_MS = 3000;

/**
 * The webmail's side: whether calls are set up and Chat's own call. `changes`: anything
 * that differs when Chatto's calls do. While in a call it is asked again every few
 * seconds: the webmail's own bar may end it.
 */
export function useHostCall(changes) {
  const [host, setHost] = useState(NO_CALLS);
  const refresh = useCallback(() => callState(getApi()).then((next) => {
    setHost((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    return next;
  }), []);
  useEffect(() => { void refresh(); }, [changes]);
  useEffect(() => {
    if (!host.call) return undefined;
    const timer = setInterval(() => void refresh(), CHECK_MS);
    return () => clearInterval(timer);
  }, [!!host.call]);
  return { host, refresh };
}

/** What can be done with calls: { join(roomId, title), leave(), show(), settings() }. */
export function callActions(services, refresh) {
  const failed = (text) => () => getApi().toast.error(text);
  return {
    async join(roomId, title) {
      const calls = getApi().calls;
      const before = await refresh();
      try {
        await joinCall({ calls, voice: services.voice, roomId, title, previous: before.call?.id });
      } catch (error) {
        getApi().toast.error(error.message);
      }
      await refresh();
    },
    leave: () => getApi().calls.leave().then(refresh).catch(failed(tr('The call couldn’t be left.'))),
    show: () => getApi().calls.show().catch(failed(tr('The call couldn’t be shown.'))),
    settings: () => getApi().calls.settings().catch(failed(tr('The settings couldn’t be opened.'))),
  };
}

/** The app's information bar, under the header of a room with a call. */
export function CallBanner({ call, viewerId, onJoin, onShow, onLeave }) {
  if (!call || (!call.active && !call.mine)) return null;
  const title = callTitle(call, viewerId);
  return h('div', { 'data-testid': 'call-banner' }, h(InfoBar, { tone: 'success', icon: 'phone-call', compact: true, title },
    call.mine ? [
      h(BarButton, { key: 'show', icon: 'maximize', onClick: onShow }, tr('Show')),
      h(BarButton, { key: 'leave', icon: 'phone-off', onClick: onLeave }, tr('Leave')),
    ] : call.join ? h(BarButton, { icon: 'phone', onClick: onJoin }, tr('Join')) : null));
}

/** Settings → Voice and video: the devices belong to the webmail, which holds them. */
export function VoiceSettings({ onOpen }) {
  return h(Section, { title: tr('Voice and video'), description: tr('Your microphone, speaker and camera for calls, with a test, and whether you join with the microphone off. Chosen in this browser.') },
    h('div', null, h(Button, { variant: 'secondary', icon: 'settings', onClick: onOpen }, tr('Choose and test devices'))));
}

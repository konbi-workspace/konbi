// konbi: the call's screen, in plain values (components/calls, lib/calls).
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useCallStore } from '@/lib/calls/controller';
import { CallQuestion } from '../call-question';
import { callTiles, featuredTile } from '../call-stage';
import { duration } from '../call-bar';
import { groupDevices, mediaProblem, readPreferences, writePreferences, PREFERENCES_KEY, DEFAULT_PREFERENCES } from '@/lib/calls/devices';
import { allowedSources } from '@/lib/calls/session';
import type { CallPerson, CallSnapshot } from '@/lib/calls/types';

const support = vi.hoisted(() => ({ answer: (_: boolean) => {} }));
vi.mock('@/lib/calls/session', async (original) => ({
  ...(await original<typeof import('@/lib/calls/session')>()),
  callsSupported: () => new Promise<boolean>((resolve) => { support.answer = resolve; }),
}));

const person = (id: string, self = false): CallPerson => ({ id, name: id, self, microphone: true, speaking: false, quality: 'good' });
const track = { attach: () => {}, detach: () => {} };
const snapshot: CallSnapshot = {
  people: [person('me', true), person('bob'), person('cy')],
  videos: [
    { key: 'cy:camera', personId: 'cy', source: 'camera', track },
    { key: 'bob:screen', personId: 'bob', source: 'screen', track },
  ],
  enabled: { microphone: true, camera: false, screen: false },
  allowed: { microphone: true, camera: true, screen: true },
  soundBlocked: false,
  undecryptable: false,
};

describe('call tiles', () => {
  it('puts shared screens first, then cameras, then voices', () => {
    expect(callTiles(snapshot).map((t) => t.key)).toEqual(['bob:screen', 'cy', 'me', 'bob']);
  });

  it('shows another’s screen large, or the chosen tile', () => {
    const tiles = callTiles(snapshot);
    expect(featuredTile(tiles, null)?.key).toBe('bob:screen');
    expect(featuredTile(tiles, 'me')?.key).toBe('me');
    expect(featuredTile(tiles.filter((t) => !t.screen), null)).toBeNull();
    expect(featuredTile(tiles.slice(0, 1), 'bob:screen')).toBeNull();
  });

  it('does not feature one’s own screen by itself', () => {
    const mine = callTiles({ ...snapshot, videos: [{ key: 'me:screen', personId: 'me', source: 'screen', track }] });
    expect(featuredTile(mine, null)).toBeNull();
  });

  it('counts time', () => {
    expect([duration(0), duration(65_400), duration(3_725_000), duration(-5)]).toEqual(['0:00', '1:05', '1:02:05', '0:00']);
  });
});

describe('what may be sent', () => {
  const permissions = (canPublish: boolean, canPublishSources: number[]) => ({ canPublish, canPublishSources }) as never;
  it('follows the server’s permissions', () => {
    expect(allowedSources(undefined)).toEqual({ microphone: true, camera: true, screen: true });
    expect(allowedSources(permissions(false, []))).toEqual({ microphone: false, camera: false, screen: false });
    expect(allowedSources(permissions(true, [2]))).toEqual({ microphone: true, camera: false, screen: false });
    expect(allowedSources(permissions(true, [1, 3, 4]))).toEqual({ microphone: false, camera: true, screen: true });
  });
});

describe('devices', () => {
  it('lists named devices, without the browser’s doubles', () => {
    expect(groupDevices([
      { deviceId: 'default', kind: 'audioinput', label: 'Default' },
      { deviceId: 'a', kind: 'audioinput', label: 'Desk mic' },
      { deviceId: 'b', kind: 'videoinput', label: '' },
      { deviceId: 'c', kind: 'audiooutput', label: 'Speakers' },
    ])).toEqual({ microphones: [{ id: 'a', label: 'Desk mic' }], cameras: [], speakers: [{ id: 'c', label: 'Speakers' }] });
  });

  it('keeps the choice, and ignores a broken one', () => {
    localStorage.clear();
    expect(readPreferences()).toEqual(DEFAULT_PREFERENCES);
    writePreferences({ microphone: 'a', camera: '', speaker: '', joinMuted: true });
    expect(readPreferences()).toMatchObject({ microphone: 'a', joinMuted: true });
    localStorage.setItem(PREFERENCES_KEY, '{"microphone":5,"joinMuted":"yes"}');
    expect(readPreferences()).toEqual(DEFAULT_PREFERENCES);
    localStorage.setItem(PREFERENCES_KEY, 'not json');
    expect(readPreferences()).toEqual(DEFAULT_PREFERENCES);
  });

  it('says what went wrong, but nothing for a closed screen picker', () => {
    expect(mediaProblem({ name: 'NotAllowedError' }, 'microphone')).toBe('blocked');
    expect(mediaProblem({ name: 'NotFoundError' }, 'camera')).toBe('missing');
    expect(mediaProblem({ name: 'NotAllowedError' }, 'screen')).toBeNull();
  });
});

describe('the question before a call', () => {
  const ask = () => useCallStore.setState({ question: { title: '#general', plugin: { id: 'chat', name: 'Chat' } } as never });

  it('takes the focus at once, and gives it to Join when the browser can', async () => {
    // The press that led here was in a plugin's frame.
    ask();
    render(<CallQuestion />);
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(screen.getByTestId('call-join'));
    await act(async () => support.answer(true));
    expect(document.activeElement).toBe(screen.getByTestId('call-join'));
  });

  it('leaves the focus where the person put it', async () => {
    ask();
    render(<CallQuestion />);
    const toggle = screen.getByTestId('call-question-camera');
    act(() => toggle.focus());
    await act(async () => support.answer(true));
    expect(document.activeElement).toBe(toggle);
  });
});

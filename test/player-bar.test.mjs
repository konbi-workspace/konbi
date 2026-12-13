// @vitest-environment jsdom
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import * as music from '../src/lib/player.js';
import { clock, PlayerBar } from '../src/ui/song-bar.js';

afterEach(() => { cleanup(); music.resetPlayer(); });

describe('the player bar', () => {
  it('drives the audio element', () => {
    let played = 0, stopped = 0;
    HTMLMediaElement.prototype.play = () => { played++; return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = () => {};
    render(h(PlayerBar, { t: (k) => k, next: () => {}, onStop: () => { stopped++; } }));
    fireEvent.click(screen.getByTestId('drive-play'));
    fireEvent.click(screen.getByTestId('drive-stop'));
    fireEvent.click(screen.getByTestId('drive-sound'));
    expect([played, stopped, music.element().muted]).toEqual([1, 1, true]);
    expect(screen.getByTestId('drive-previous').disabled).toBe(true);
    expect(screen.getByTestId('drive-next').disabled).toBe(false);
    expect(music.element().controls).toBeFalsy();
  });
  it('writes times', () => {
    expect([clock(0), clock(75), clock(3725), clock(NaN)]).toEqual(['0:00', '1:15', '1:02:05', '0:00']);
  });
});

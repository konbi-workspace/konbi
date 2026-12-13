// Mount Fuji, konbi's mascot, under the sky of a day: our own ink paintings (art/fuji_ink.py),
// carried inside the plugin, so no picture is fetched.
import { createElement as h } from 'react';
import clear from '../art/clear.jpg';
import clearSmall from '../art/clear-small.jpg';
import cloudy from '../art/cloudy.jpg';
import cloudySmall from '../art/cloudy-small.jpg';
import fog from '../art/fog.jpg';
import fogSmall from '../art/fog-small.jpg';
import drizzle from '../art/drizzle.jpg';
import drizzleSmall from '../art/drizzle-small.jpg';
import rain from '../art/rain.jpg';
import rainSmall from '../art/rain-small.jpg';
import snow from '../art/snow.jpg';
import snowSmall from '../art/snow-small.jpg';
import storm from '../art/storm.jpg';
import stormSmall from '../art/storm-small.jpg';
import night from '../art/night.jpg';
import nightSmall from '../art/night-small.jpg';

const SCENES = { clear: [clear, clearSmall], cloudy: [cloudy, cloudySmall], fog: [fog, fogSmall], drizzle: [drizzle, drizzleSmall], rain: [rain, rainSmall], snow: [snow, snowSmall], storm: [storm, stormSmall], night: [night, nightSmall] };

/** `word` as sky() names it, or 'night'; `small` for a tile of the week. */
export function FujiScene({ word, title, small, style }) {
  const name = SCENES[word] ? word : 'cloudy';
  return h('img', { src: SCENES[name][small ? 1 : 0], alt: title, 'data-scene': name, draggable: false, style: { display: 'block', width: '100%', objectFit: 'cover', objectPosition: 'center bottom', ...style } });
}

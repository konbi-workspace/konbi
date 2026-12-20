// A calendar event carries a tag as a keyword of its own ("tag-<id>"), kept with the event on the
// server. Only events about six months either side of today are listed.
import { labelId } from './mail.js';

const DAY = 86_400_000;
const wall = (time) => new Date(time).toISOString().slice(0, 19);

export const setOnEvent = (api, eventId, tag, on) => api.calendar.updateEvent(eventId, { keywords: { [labelId(tag)]: on ? true : null } });

export const eventsOf = async (api, tag, now = Date.now()) => api.calendar.getEvents({ from: wall(now - 182 * DAY), to: wall(now + 183 * DAY), keyword: labelId(tag) });

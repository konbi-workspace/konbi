// konbi: host side of api.calls (permission ui:calls). A plugin asks the person to join a
// call and, once they agreed, hands over its token and key; lib/calls/controller.ts holds
// the rules.

import type { InstalledPlugin } from '../plugin-types';
import { callStateFor, connectCall, leaveByPlugin, openCallSettings, prepareCall, setExpanded, useCallStore } from '../calls/controller';
import { readObject, readString, withinRate } from './host-api-input';
import { oneLine } from './host-api-notify';

export const MAX_CALL_TITLE = 80;
export const CALL_QUESTIONS_PER_MINUTE = 6;
const MAX_ID = 200;
const MAX_TOKEN = 8192;
const MAX_KEY = 512;

export function doCallsPrepare(plugin: InstalledPlugin, input: unknown): Promise<{ ticket: string } | null> {
  const method = 'calls.prepare';
  const data = readObject(input, method, 'call', ['title']);
  const title = oneLine(readString(data.title, method, 'title', MAX_CALL_TITLE, { min: 1 }));
  if (!title) throw new Error(`${method}: title must not be empty`);
  if (!withinRate('calls', plugin.id, CALL_QUESTIONS_PER_MINUTE)) throw new Error(`${method}: at most ${CALL_QUESTIONS_PER_MINUTE} call questions a minute`);
  return prepareCall({ id: plugin.id, name: plugin.name || plugin.id }, title);
}

export function doCallsConnect(plugin: InstalledPlugin, ticket: unknown, input: unknown): Promise<void> {
  const method = 'calls.connect';
  const data = readObject(input, method, 'call', ['id', 'token', 'key']);
  return connectCall({ id: plugin.id, name: plugin.name || plugin.id }, readString(ticket, method, 'ticket', 64, { min: 1 }), {
    id: readString(data.id, method, 'id', MAX_ID, { min: 1 }),
    token: readString(data.token, method, 'token', MAX_TOKEN, { min: 1 }),
    key: readString(data.key, method, 'key', MAX_KEY, { min: 1 }),
  });
}

export const doCallsState = (plugin: InstalledPlugin) => callStateFor(plugin.id);
export const doCallsLeave = (plugin: InstalledPlugin) => leaveByPlugin(plugin.id);

/** Shows the plugin's own call. */
export function doCallsShow(plugin: InstalledPlugin): boolean {
  if (useCallStore.getState().call?.plugin.id !== plugin.id) return false;
  setExpanded(true);
  return true;
}

export function doCallsSettings(): void {
  openCallSettings();
}

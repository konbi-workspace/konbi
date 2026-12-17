// Whether network folders (SPEC F23) answer. The service only knows what was set up, so each
// folder shown is listed in turn: one request at a time (one of the proxy's eight places),
// again every minute, and not while the page is hidden. A dead server costs client.list's
// LIST_LIMIT.

import { useEffect, useState } from 'react';

export const PROBE_EVERY = 60000;

// What says the folder didn't answer. The rest (no connection to Drive, too many requests,
// a cancelled one) says nothing about it: the last known state stays.
const DOWN = new Set(['no_answer', 'timeout', 'server', 'not_found', 'forbidden', 'rejected']);

let down = new Set();
const checked = new Map();                                // path → when it was last asked
const watchers = new Set();                               // {client, paths, tell}
let timer = null;
let busy = false;

const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

function mark(path, isDown) {
  if (down.has(path) === isDown) return;
  down = new Set(down);
  if (isDown) down.add(path); else down.delete(path);
  for (const w of watchers) w.tell(down);
}

function plan() {
  clearTimeout(timer);
  timer = null;
  if (busy || hidden()) return;
  let next = null;
  for (const { client, paths } of watchers) {
    for (const path of paths) {
      const at = checked.has(path) ? checked.get(path) + PROBE_EVERY : 0;
      if (!next || at < next.at) next = { client, path, at };
    }
  }
  if (next) timer = setTimeout(() => void probe(next), Math.max(0, next.at - Date.now()));
}

async function probe({ client, path }) {
  busy = true;
  try {
    await client.list(path, { fresh: true });
    mark(path, false);
  } catch (err) {
    if (DOWN.has(err?.code)) mark(path, true);
  }
  checked.set(path, Date.now());
  busy = false;
  plan();
}

if (typeof document !== 'undefined') document.addEventListener('visibilitychange', plan);

/** The paths among `network` that don't answer. */
export function useUnreachable(client, network) {
  const [state, setState] = useState(down);
  const key = [...network].sort().join('\n');
  useEffect(() => {
    if (!client || !key) return undefined;
    const watcher = { client, paths: key.split('\n'), tell: setState };
    watchers.add(watcher);
    setState(down);
    plan();
    return () => { watchers.delete(watcher); plan(); };
  }, [client, key]);
  return state;
}

/** For tests: forget what was found. */
export function forgetReach() {
  clearTimeout(timer);
  down = new Set();
  checked.clear();
  watchers.clear();
  busy = false;
}

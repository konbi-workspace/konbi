// Network folders in Drive's search (SPEC F28). Another server holds them, so konbi's service
// can't look there: Drive lists them itself, a folder at a time, nearest first, within limits.
// What it finds is kept a few minutes, so that typing doesn't walk them again.

export const MOST_FOLDERS = 300;                        // well within the proxy's 1500 a minute
export const WALK_MS = 20000;
export const KEEP_MS = 3 * 60 * 1000;
const AT_ONCE = 3;

const indexes = new WeakMap();                          // per file server client

function walk(client, roots, { folders = MOST_FOLDERS, ms = WALK_MS, now = Date.now } = {}) {
  const index = { key: roots.join('\n'), at: now(), entries: [], done: false, more: false, failed: [], listeners: new Set() };
  const queue = [...roots];
  const until = now() + ms;
  let listed = 0;
  const tell = () => { for (const fn of index.listeners) fn(); };
  let busy = 0;
  // A few folders at a time; each that answers may bring more.
  index.finished = new Promise((finish) => {
    const end = () => { index.done = true; tell(); finish(); };
    const next = () => {
      while (busy < AT_ONCE && queue.length) {
        if (listed >= folders || now() >= until) { index.more = true; queue.length = 0; break; }
        const path = queue.shift();
        listed += 1; busy += 1;
        // A server that doesn't answer mustn't hold the search for ever.
        within(client.list(path), Math.max(1000, until - now())).then(
          (entries) => {
            for (const e of entries) {
              index.entries.push({ path: e.path, name: e.name, dir: e.isDir, size: e.size, modified: e.modified });
              if (e.isDir && !e.isLink) queue.push(e.path);
            }
          },
          () => { if (roots.includes(path)) index.failed.push(path.split('/').pop()); else index.more = true; },
        ).then(() => { busy -= 1; next(); if (busy) tell(); });
      }
      if (!busy && !queue.length && !index.done) end();
    };
    next();
  });
  return index;
}

function within(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(new Error('slow')), ms); })]).finally(() => clearTimeout(timer));
}

/** The walk of these network folders: the one under way or still fresh, else a new one. */
export function networkIndex(client, roots, opts = {}) {
  const key = [...roots].sort().join('\n');
  const have = indexes.get(client);
  if (have && have.key === key && (!have.done || (opts.now ?? Date.now)() - have.at < KEEP_MS)) return have;
  const index = walk(client, [...roots].sort(), opts);
  indexes.set(client, index);
  return index;
}

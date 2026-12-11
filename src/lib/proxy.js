// The webmail carries at most 8 requests of a plugin at once. Chat's client and the
// pages beside it ask for more than that when they open, so the requests of a frame
// queue here, and one still refused (the other frame's count too) is tried again.
const MOST = 6;
const BUSY = /at most \d+ proxy requests|too many concurrent/i;
let running = 0;
const waiting = [];

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function slot() {
  if (running >= MOST) await new Promise((resolve) => waiting.push(resolve));
  else running++;
}
// A finished request hands its place to the next, if one waits.
const release = () => { const next = waiting.shift(); if (next) next(); else running--; };

/** api.proxy.fetch, queued. */
export async function proxyRequest(api, ...request) {
  await slot();
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await api.proxy.fetch(...request);
        if (!(res?.proxyError && BUSY.test(res.proxyError)) || attempt >= 6) return res;
      } catch (error) {
        if (!BUSY.test(error?.message) || attempt >= 6) throw error;
      }
      await pause(150 * (attempt + 1));
    }
  } finally {
    release();
  }
}

// Where the page stands, as the path below /apps/podcasts, so that the phone's Back works:
// "" (to listen), "started", "shows", "show/<id>", "directory[/<category>]", "add", "playing".
const VIEWS = ['started', 'shows', 'show', 'directory', 'add', 'playing'];
const plain = (text) => { try { return decodeURIComponent(text); } catch { return text; } };

export function parseRoute(path = '') {
  const [first, second] = String(path).split('/').filter(Boolean);
  if (!VIEWS.includes(first) || (first === 'show' && !/^\d+$/.test(second ?? ''))) return { view: 'latest', arg: null };
  return { view: first, arg: second ? plain(second).replaceAll('~2F', '/') : null };
}

export function routePath({ view = 'latest', arg = null } = {}) {
  if (view === 'latest') return '';
  return arg === null ? view : `${view}/${String(arg).replaceAll('/', '~2F')}`;
}

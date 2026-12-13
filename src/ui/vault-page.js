// The Vault app: which screen to show, locking, and keeping the open vault fresh
// (SPEC 5, 6.2).
import { useShellEvents } from '../lib/shell-header.js';
import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, EmptyState, Loading, Page } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { showPage } from '../lib/page.js';
import { createVault } from '#vault';
import { CreateScreen, UnlockScreen } from './lock-screen.js';
import { OpenVault } from './open-vault.js';
import { useNarrow } from './parts.js';
import { loadSettings } from '../lib/prefs.js';
import { DEFAULT_SETTINGS } from '../model/settings.js';

export const REFRESH = 60 * 1000;
const DATA = ['items', 'folders', 'organisations', 'collections', 'waiting', 'creator', 'userId'];
const dataOf = (result) => Object.fromEntries(DATA.map((k) => [k, result[k]]).filter(([, v]) => v !== undefined));

/** `active` is false while the page is kept loaded and the user is in another app. */
export function VaultPage({ active = true, headerPress, menuTick }) {
  useShellEvents(headerPress, menuTick);
  const api = getApi();
  const t = api.i18n.t;
  const narrow = useNarrow();
  const holder = useRef(null);
  if (!holder.current) holder.current = createVault(api);
  const vault = holder.current;
  const [screen, setScreen] = useState({ state: 'loading' });
  const [data, setData] = useState(null);

  const look = useCallback(async () => {
    try {
      setScreen(await vault.status());
    } catch (error) {
      setScreen({ state: error.status === 403 || error.message === 'unavailable' ? 'unavailable' : 'unreachable' });
    }
  }, [vault]);
  useEffect(() => { void look(); }, [look]);

  const lock = useCallback((notice = null) => {
    vault.lock();
    setData(null);
    setScreen((s) => ({ ...s, state: 'locked', notice }));
  }, [vault]);

  const opened = (next) => { setData(next); setScreen((s) => ({ ...s, state: 'open', notice: null })); };
  const unlocked = !!data;

  // The app bar says whether the vault is open: locking it, or closing its frame, shuts the padlock.
  useEffect(() => {
    if (!unlocked) return undefined;
    void showPage(api, true);
    return () => { void showPage(api); };
  }, [unlocked]);

  // The person's choices, read again on every return: Settings is another frame.
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const minutes = useRef(DEFAULT_SETTINGS.lockMinutes);
  const read = useCallback(() => loadSettings(api).then((next) => { minutes.current = next.lockMinutes; setSettings(next); }), [api]);
  useEffect(() => { if (active) void read(); }, [active, unlocked, read]);

  // Forgotten after the chosen time without use (time in another app counts), and when
  // the frame closes.
  const last = useRef(Date.now());
  const idle = () => Date.now() - last.current >= minutes.current * 60000;
  const idleNotice = () => t('locked.idle', { count: minutes.current });
  useEffect(() => {
    if (!unlocked) return undefined;
    last.current = Date.now();
    const used = () => { last.current = Date.now(); };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    events.forEach((e) => window.addEventListener(e, used, { passive: true }));
    // A clock comparison, so a computer that slept locks as soon as it wakes.
    const id = setInterval(() => { if (idle()) lock(idleNotice()); }, 5000);
    return () => { clearInterval(id); events.forEach((e) => window.removeEventListener(e, used)); };
  }, [unlocked, lock]);
  useEffect(() => () => vault.lock(), [vault]);

  /** What went wrong, said; a session that ended locks the vault. */
  const failed = useCallback((error) => {
    if (error.code === 'ended' || error.code === 'locked') { lock(t('locked.ended')); return {}; }
    if (/out of date/i.test(error.message)) {
      api.toast.error(t('error.changed'));
      void vault.refresh().then((next) => { if (next) setData(next); }).catch(() => {});
      return { conflict: true };
    }
    api.toast.error(t('error.save'));
    return {};
  }, [lock, vault]);

  // Fresh while on screen, and at once on coming back; out of sight it asks nothing.
  useEffect(() => {
    if (!unlocked || !active) return undefined;
    if (idle()) { lock(idleNotice()); return undefined; }
    const refresh = () => { vault.refresh().then((next) => { if (next) setData(next); }, (e) => { if (e.code === 'ended') lock(t('locked.ended')); }); };
    refresh();
    const id = setInterval(refresh, REFRESH);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(id); window.removeEventListener('focus', refresh); };
  }, [unlocked, active, vault, lock]);

  // One change at a time: Vaultwarden notices an out-of-date copy only after two seconds.
  const queue = useRef(Promise.resolve());
  const run = useCallback((job) => {
    const next = queue.current.then(job).then(
      (result) => { setData(dataOf(result)); return { ...result, ok: true }; },
      (error) => ({ ok: false, ...failed(error) }),
    );
    queue.current = next;
    return next;
  }, [failed]);
  const done = (job) => run(job).then((r) => r.ok);
  /** A question to the server that changes nothing: an ended session still locks. */
  const ask = (job) => job().catch((error) => { if (error.code === 'ended' || error.code === 'locked') lock(t('locked.ended')); throw error; });
  const sharing = {
    create: (name, collection) => run(() => vault.shared.create(name, collection)).then((r) => (r.ok ? r : null)),
    invite: (org, email, access) => done(() => vault.shared.invite(org, email, access)),
    confirm: (org, member, publicKey) => done(() => vault.shared.confirm(org, member, publicKey)),
    setAccess: (org, member, access) => done(() => vault.shared.setAccess(org, member, access)),
    removeMember: (org, member) => done(() => vault.shared.removeMember(org, member)),
    saveCollection: (org, name, id) => done(() => vault.shared.saveCollection(org, name, id)),
    removeCollection: (org, id) => done(() => vault.shared.removeCollection(org, id)),
    move: (item, org, ids) => done(() => vault.shared.move(item, org, ids)),
    setCollections: (item, ids) => done(() => vault.shared.setCollections(item, ids)),
    members: (org) => ask(() => vault.shared.members(org)),
    people: () => ask(() => vault.shared.people()),
    myFingerprint: () => ask(() => vault.shared.myFingerprint()),
    fingerprintOf: (userId) => ask(() => vault.shared.fingerprintOf(userId).catch((error) => { api.toast.error(t('error.save')); throw error; })),
    // Says its own errors: a wrong master password belongs beside its field.
    destroy: async (org, master) => { setData(dataOf(await vault.shared.destroy(org, master))); },
  };
  /** A change that ends every session: the vault is locked and says what happened. */
  const ending = async (job, said) => { await job(); setData(null); api.toast.success(t(said)); await look(); };
  const account = {
    info: () => ask(() => vault.account()),
    // These say their own errors, beside the field they are about.
    changePassword: (current, next, iterations) => ending(() => vault.changePassword(current, next, iterations), 'password.done'),
    changeAddress: (current) => ending(() => vault.changeAddress(current), 'address.done'),
    prepareTwoStep: (master) => ask(() => vault.prepareTwoStep(master)),
    enableTwoStep: (prepared, code) => ask(() => vault.enableTwoStep(prepared, code)),
    disableTwoStep: (master) => ask(() => vault.disableTwoStep(master)),
    recoveryCode: (master) => ask(() => vault.recoveryCode(master)),
  };

  const actions = {
    shared: sharing,
    account,
    // Says its own error, beside the field.
    checkMaster: (master) => vault.checkMaster(master),
    save: (item) => run(() => vault.save(item)),
    trash: (id) => done(() => vault.trash(id)),
    restore: (id) => done(() => vault.restore(id)),
    remove: (id) => done(() => vault.remove(id)),
    saveFolder: (name, id) => done(() => vault.saveFolder(name, id)),
    removeFolder: (id) => done(() => vault.removeFolder(id)),
    importItems: (items) => run(() => vault.importItems(items)).then((r) => (r.ok ? r : null)),
    attach: (item, file) => done(() => vault.attach(item, file)),
    removeAttachment: (item, id) => done(() => vault.removeAttachment(item, id)),
    download: (item, file) => vault.download(item, file).catch((error) => { if (error.code === 'ended' || error.code === 'locked') lock(t('locked.ended')); throw error; }),
    // These two say their own errors: a wrong master password belongs beside its field.
    exportAll: (master, password) => vault.exportAll(master, password),
    destroy: async (master) => { await vault.destroy(master); setData(null); api.toast.success(t('delete.done')); await look(); },
  };

  let body;
  const { state, email, notice } = screen;
  if (state === 'loading') body = h(Page, null, h(Loading, { label: t('app.loading') }));
  else if (state === 'none') body = h(CreateScreen, { api, email, onCreate: async (p) => opened(await vault.create(p)) });
  else if (state === 'locked') body = h(UnlockScreen, { api, email, notice, onUnlock: async (p, second) => opened(await vault.unlock(p, second)) });
  else if (state === 'open' && data) body = h(OpenVault, { api, narrow, data, actions, settings, onLock: () => lock() });
  else {
    body = h(EmptyState, { icon: 'lock', title: t(state === 'disabled' ? 'app.disabled' : state === 'unavailable' ? 'app.none' : 'app.unreachable') });
  }
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--color-background)' } },
    vault.sample ? h('div', { 'data-testid': 'sample-banner', style: { flex: 'none', padding: 8, borderBottom: '1px solid var(--color-border)' } }, h(Alert, { tone: 'warning', icon: 'alert-triangle' }, t('app.sample'))) : null,
    h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflowY: 'auto' } }, body));
}

// Tools of the open vault: password check, import, export, and deleting the vault
// (SPEC 9, M3). Everything is worked out in this browser.
import { createElement as h, useMemo, useRef, useState, useEffect } from 'react';
import { Alert, Button, Card, Checkbox, Field, Input, ListRow, Icon, Page, Row, Text, Toolbar, ToolbarButton } from '@plugin-host/ui';
import { health } from '../model/health.js';
import { MAX_IMPORT_BYTES, fromBitwarden, importFolders, readImport } from '../model/import.js';
import { unprotect } from '../model/export.js';
import { MASTER_MINIMUM, masterProblem } from '../model/password.js';
import { subtitle } from '../model/list.js';
import { TYPES } from '../model/items.js';
import { Phrase } from './phrase.js';

const column = { display: 'flex', flexDirection: 'column', gap: 12 };

export function Secret({ label, value, onChange, error, testid, hint, autoComplete = 'off' }) {
  return h(Field, { label, error, hint }, h(Input, { type: 'password', value, autoComplete, 'data-testid': testid, 'aria-label': label, onChange: (e) => onChange(e.target.value) }));
}

function Check({ api, items, onOpen }) {
  const t = api.i18n.t;
  const result = useMemo(() => health(items), [items]);
  const [open, setOpen] = useState(false);
  const reused = result.reused.reduce((n, group) => n + group.length, 0);
  const clean = !result.weak.length && !reused;
  const row = (item, why) => h(ListRow, {
    key: `${why}:${item.id}`, title: item.name, subtitle: subtitle(item) || t('type.1'), onClick: () => onOpen(item.id),
    icon: h('span', { style: { display: 'flex', flex: 'none', color: 'var(--color-warning)' } }, h(Icon, { name: 'alert-triangle', size: 'md' })),
  });
  const heading = (text) => h('div', { style: { marginTop: 12 } }, h(Text, { size: 'xs', tone: 'muted', weight: 'semibold' }, text));
  return h(Card, { title: t('check.title') },
    h('div', { style: column, 'data-testid': 'tool-check' },
      h(Text, { size: 'sm' }, t('check.summary', { count: result.checked })),
      clean ? h(Alert, { tone: 'success', icon: 'shield-check' }, t('check.clean'))
        : h(Alert, { tone: 'warning', icon: 'alert-triangle' }, t('check.found', { weak: result.weak.length, reused })),
      clean ? null : h(Row, null, h(Button, { size: 'sm', variant: 'secondary', onClick: () => setOpen((v) => !v) }, t(open ? 'check.hide' : 'check.show'))),
      open && result.weak.length ? h('div', { 'data-testid': 'check-weak' }, heading(t('check.weak')), h('div', { role: 'list' }, result.weak.map((i) => row(i, 'weak')))) : null,
      open ? result.reused.map((group, n) => h('div', { key: n, 'data-testid': 'check-reused' }, heading(t('check.same', { count: group.length })), h('div', { role: 'list' }, group.map((i) => row(i, 'reused'))))) : null,
      h(Text, { size: 'xs', tone: 'muted' }, t('check.note'))));
}

function counted(t, items) {
  const parts = Object.entries(TYPES).map(([name, type]) => {
    const count = items.filter((i) => i.type === type).length;
    return count ? t(`count.${name}`, { count }) : null;
  }).filter(Boolean);
  const folders = importFolders(items).length;
  if (folders) parts.push(t('count.folder', { count: folders }));
  return parts.join(', ');
}

function Import({ api, actions }) {
  const t = api.i18n.t;
  const picker = useRef(null);
  const [state, setState] = useState(null);       // { name, read } | { name, protected } | { done }
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const reset = () => { setState(null); setPassword(''); setError(null); };

  const choose = async (file) => {
    if (!file) return;
    reset();
    if (file.size > MAX_IMPORT_BYTES) { setError(t('import.large')); return; }
    try {
      const read = readImport(await file.text());
      setState(read.protected ? { name: file.name, protected: read.protected } : { name: file.name, read });
    } catch (failure) {
      setError(t(failure.code === 'unsupported' ? 'import.tied' : 'import.unknown'));
    }
  };
  const open = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      setState({ name: state.name, read: fromBitwarden(await unprotect(state.protected, password)) });
      setPassword('');
    } catch (failure) {
      setError(t(failure.code === 'integrity' ? 'import.wrong' : failure.code === 'argon2' ? 'import.argon2' : 'import.unknown'));
    } finally { setBusy(false); }
  };
  const run = async () => {
    setBusy(true);
    const done = await actions.importItems(state.read.items);
    setBusy(false);
    if (done) setState({ done: { added: done.added, tooLong: done.tooLong, skipped: state.read.skipped.length } });
  };

  const read = state?.read;
  return h(Card, { title: t('import.title') },
    h('div', { style: column, 'data-testid': 'tool-import' },
      h(Text, { size: 'sm' }, t('import.intro')),
      error ? h(Alert, { tone: 'danger' }, error) : null,
      h('input', { ref: picker, type: 'file', accept: '.json,.csv,text/csv,application/json', 'data-testid': 'import-input', style: { display: 'none' }, onChange: (e) => { const [file] = e.target.files; e.target.value = ''; void choose(file); } }),
      state?.protected ? h('form', { onSubmit: open, style: column },
        h(Text, { size: 'sm' }, t('import.protected', { name: state.name })),
        h(Secret, { label: t('import.password'), value: password, onChange: setPassword, testid: 'import-password' }),
        h(Row, { gap: 2 }, h(Button, { type: 'submit', size: 'sm', busy, disabled: !password || busy }, t('import.open')), h(Button, { size: 'sm', variant: 'ghost', onClick: reset }, t('common.cancel')))) : null,
      read ? h('div', { style: column, 'data-testid': 'import-preview' },
        h(Alert, { tone: 'info' }, read.items.length ? t('import.found', { name: state.name, what: counted(t, read.items) }) : t('import.nothing', { name: state.name })),
        read.skipped.length ? h(Text, { size: 'xs', tone: 'muted' }, t('import.skipped', { count: read.skipped.length })) : null,
        h(Text, { size: 'xs', tone: 'muted' }, t('import.twice')),
        h(Row, { gap: 2 }, h(Button, { size: 'sm', icon: 'upload', busy, disabled: busy || !read.items.length, onClick: () => void run() }, t('import.run', { count: read.items.length })), h(Button, { size: 'sm', variant: 'ghost', disabled: busy, onClick: reset }, t('common.cancel')))) : null,
      state?.done ? h('div', { style: column, 'data-testid': 'import-done' },
        h(Alert, { tone: 'success', icon: 'check' }, t('import.done', { count: state.done.added })),
        state.done.tooLong.length ? h(Alert, { tone: 'warning' }, t('import.tooLong', { names: state.done.tooLong.join(', ') })) : null,
        h(Alert, { tone: 'warning', icon: 'alert-triangle' }, t('import.clean'))) : null,
      !state || state.done ? h(Row, null, h(Button, { size: 'sm', variant: 'secondary', icon: 'file', onClick: () => picker.current?.click() }, t('import.choose'))) : null));
}

function Export({ api, actions }) {
  const t = api.i18n.t;
  const [master, setMaster] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const problem = masterProblem(password, again);
  const submit = async (e) => {
    e.preventDefault();
    if (!master || problem || busy) return;
    setBusy(true); setError(null); setDone(null);
    try {
      const made = await actions.exportAll(master, password);
      await api.ui.downloadFile({ content: made.text, filename: `konbi-vault-${new Date().toISOString().slice(0, 10)}.json`, contentType: 'application/json' });
      setDone(made); setMaster(''); setPassword(''); setAgain('');
    } catch (failure) {
      setError(t(failure.code === 'integrity' ? 'error.password' : 'export.failed'));
    } finally { setBusy(false); }
  };
  return h(Card, { title: t('export.title') },
    h('form', { onSubmit: submit, style: column, 'data-testid': 'tool-export' },
      h(Text, { size: 'sm' }, t('export.intro')),
      error ? h(Alert, { tone: 'danger' }, error) : null,
      done ? h(Alert, { tone: 'success', icon: 'check' }, t('export.done', { count: done.count })) : null,
      done?.left ? h(Alert, { tone: 'warning' }, t('export.left', { count: done.left })) : null,
      h(Secret, { label: t('locked.password'), value: master, onChange: setMaster, testid: 'export-master' }),
      h(Secret, { label: t('export.password'), value: password, onChange: setPassword, testid: 'export-password', autoComplete: 'new-password',
        hint: t('create.hint', { count: MASTER_MINIMUM }), error: password && problem && problem !== 'different' && (problem !== 'short' || again) ? t(`create.${problem}`, { count: MASTER_MINIMUM }) : undefined }),
      h(Secret, { label: t('export.again'), value: again, onChange: setAgain, testid: 'export-again', autoComplete: 'new-password', error: again && password !== again ? t('create.different') : undefined }),
      h(Row, null, h(Button, { type: 'submit', size: 'sm', icon: 'download', busy, disabled: !master || !!problem || busy }, t('export.run')))));
}

function Delete({ api, actions }) {
  const t = api.i18n.t;
  const [open, setOpen] = useState(false);
  const [master, setMaster] = useState('');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    if (!master || !sure || busy) return;
    setBusy(true); setError(null);
    try {
      await actions.destroy(master);
    } catch (failure) {
      setError(t(failure.code === 'integrity' ? 'error.password' : /last owner/i.test(failure.message) ? 'delete.lastOwner' : 'delete.failed'));
      setBusy(false);
    }
  };
  return h(Card, { title: t('delete.title') },
    h('div', { style: column, 'data-testid': 'tool-delete' },
      h(Text, { size: 'sm' }, t('delete.intro')),
      open ? h('form', { onSubmit: submit, style: column },
        error ? h(Alert, { tone: 'danger' }, error) : null,
        h(Secret, { label: t('locked.password'), value: master, onChange: setMaster, testid: 'delete-master' }),
        h(Checkbox, { checked: sure, onChange: setSure, label: t('delete.sure') }),
        h(Row, { gap: 2 }, h(Button, { type: 'submit', size: 'sm', variant: 'destructive', icon: 'trash', busy, disabled: !master || !sure || busy }, t('delete.run')), h(Button, { size: 'sm', variant: 'ghost', onClick: () => { setOpen(false); setMaster(''); setSure(false); } }, t('common.cancel'))))
        : h(Row, null, h(Button, { size: 'sm', variant: 'secondary', onClick: () => setOpen(true) }, t('delete.open')))));
}

function MyPhrase({ api, actions }) {
  const t = api.i18n.t;
  const [phrase, setPhrase] = useState('');
  useEffect(() => { actions.shared.myFingerprint().then(setPhrase, () => {}); }, []);
  return h(Card, { title: t('phrase.title') },
    h('div', { style: column, 'data-testid': 'tool-phrase' }, h(Text, { size: 'sm' }, t('phrase.intro')), h(Phrase, { value: phrase })));
}

export function Tools({ api, narrow, data, actions, onMenu, onOpenItem }) {
  const t = api.i18n.t;
  return h('section', { 'data-testid': 'vault-tools', style: { display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, height: '100%' } },
    h(Toolbar, null,
      narrow ? h(ToolbarButton, { icon: 'menu-2', label: t('nav.menu'), compact: true, onClick: onMenu }) : null,
      h('div', { style: { padding: '0 8px' } }, h(Text, { weight: 'medium' }, t('nav.tools')))),
    h('div', { style: { flex: 1, minHeight: 0, overflowY: 'auto' } },
      h(Page, null,
        h(Check, { api, items: data.items, onOpen: onOpenItem }),
        h(Import, { api, actions }),
        h(Export, { api, actions }),
        data.organisations?.length ? h(MyPhrase, { api, actions }) : null,
        h(Delete, { api, actions }))));
}

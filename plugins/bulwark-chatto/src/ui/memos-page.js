// TALK's memos page: write one, find it again by tag or words, tick its tasks, discuss it,
// and send it to a conversation. The memos are Memos' (lib/memos.js); the page is ours.
import { ShellBar } from '../lib/shell-header.js';
import { createElement as h, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, EmptyState, Icon, Loading, SearchInput, ToolbarButton } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { memosApi } from '../lib/memos.js';
import { hashKey, tagColors } from '../lib/tag-colors.js';
import { blocks, forChat, toggleTask } from '../lib/memo-text.js';
import { renderMessage } from '../lib/markdown.js';
import { direct, DM } from '../lib/rooms.js';
import { listTime, timeLabel } from '../lib/timeline.js';
import { useServer } from './server.js';
import { useWidth, NARROW, useSubscription } from './hooks.js';
import { person } from '../lib/view.js';
import { Menu as Popup } from './popover.js';
import { Face, line, mix, muted, plainButton, tagToken } from './parts.js';
import { MessageStyles } from './styles.js';
import { season } from './seasons.js';
import { MemosCalendar } from './memos-calendar.js';
import { tr } from '../lib/i18n.js';

// Whether the side menu's tags are folded: kept with the account, remembered while the page moves around.
const TAGS_FOLDED = 'memosTagsFolded';
let tagsFolded = false;
let recalledFold = null;

const clip = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 };
const card = { background: 'var(--color-background)', border: line, borderRadius: 12, boxShadow: '0 1px 2px rgb(0 0 0 / 0.08)' };
const PICTURE = /^image\/(png|jpe?g|gif|webp|avif)$/i;
const SHARED_MOST = 8000;

// A memo is a note: its headings stay close to the size of its text.
const CSS = '.memo-text h1,.memo-text h2{font-size:1.2em;margin:4px 0}.memo-text h3,.memo-text h4,.memo-text h5,.memo-text h6{font-size:1.05em;margin:4px 0}[data-memo]:focus{outline:2px solid var(--color-primary);outline-offset:1px}';

const openLink = (url) => Promise.resolve(getApi().ui.openExternalUrl(url)).catch(() => {});
const failed = (text) => () => getApi().toast.error(text);
const when = (iso) => { if (!iso) return ''; const date = new Date(iso); const day = listTime(date); return day === timeLabel(date) ? day : `${day}, ${timeLabel(date)}`; };

/** The text, with its tasks as boxes one can tick. */
function Text({ content, onToggle }) {
  return h('div', { className: 'chat-body memo-text', style: { lineHeight: 1.55, overflowWrap: 'anywhere' } },
    blocks(content).map((b, i) => (b.kind === 'text' ? h('div', { key: i }, renderMessage(b.text, { openLink }))
      : h('label', { key: i, style: { display: 'flex', alignItems: 'flex-start', gap: 8, paddingInlineStart: b.depth * 20, cursor: onToggle ? 'pointer' : 'default' } },
        h('input', { type: 'checkbox', checked: b.done, disabled: !onToggle, onChange: () => onToggle(b.line), style: { marginTop: 4, accentColor: 'var(--color-success)' } }),
        h('span', { style: b.done ? { textDecoration: 'line-through', color: muted } : null }, renderMessage(b.text, { openLink }))))));
}

function Picture({ memos, file }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let url = null; let gone = false;
    memos.file(file).then((bytes) => { if (!gone) { url = URL.createObjectURL(new Blob([bytes], { type: file.type })); setSrc(url); } }).catch(() => {});
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [file.name]);
  return src ? h('img', { src, alt: file.filename, style: { display: 'block', maxWidth: '100%', maxHeight: 360, borderRadius: 8, marginTop: 8, border: line } })
    : h('div', { style: { height: 80, marginTop: 8, borderRadius: 8, background: mix('--color-muted', 70) } });
}

function File({ memos, file }) {
  const download = () => memos.file(file).then((bytes) => getApi().ui.downloadFile({ content: new Uint8Array(bytes), filename: file.filename, contentType: file.type })).catch(failed(tr('{0} couldn’t be downloaded.', file.filename)));
  return h('button', { type: 'button', onClick: download, style: { ...plainButton, display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, padding: '8px 10px', border: line, borderRadius: 8, maxWidth: '100%' } },
    h(Icon, { name: 'paperclip', size: 'sm' }), h('span', { style: clip }, file.filename));
}

/** The box to write or change a memo. `onSave(content, visibility, files)` resolves when kept. */
function Editor({ initial = '', visibility: first = 'PRIVATE', space, label, onSave, onCancel, attachments = true, focus = false }) {
  const [text, setText] = useState(initial);
  const [visibility, setVisibility] = useState(first);
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const chooser = useRef(null);
  const field = useRef(null);
  useEffect(() => { if (focus) { const el = field.current; el?.focus(); el?.setSelectionRange(el.value.length, el.value.length); } }, []);
  const off = busy || (!text.trim() && !files.length);
  const save = () => {
    if (off) return;
    setBusy(true);
    Promise.resolve(onSave(text.trim() || files.map((f) => f.name).join(', '), visibility, files))
      .then(() => { setText(''); setFiles([]); setVisibility(first); }).catch(failed(tr('The memo couldn’t be saved.'))).finally(() => setBusy(false));
  };
  const task = () => { setText((t) => `${t}${t && !t.endsWith('\n') ? '\n' : ''}- [ ] `); field.current?.focus(); };
  const choice = (value, icon, name) => h('button', { type: 'button', 'aria-pressed': visibility === value, onClick: () => setVisibility(value),
    style: { ...plainButton, display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 10px', borderRadius: 14, fontSize: 12.5, background: visibility === value ? mix('--color-success', 22) : 'transparent', color: visibility === value ? 'var(--color-foreground)' : muted } },
  h(Icon, { name: icon, size: 'xs' }), name);
  return h('div', { 'data-testid': 'memo-editor', style: { ...card, padding: 10 } },
    h('textarea', { ref: field, value: text, rows: Math.min(14, Math.max(3, text.split('\n').length)), placeholder: tr('Write a memo… #tags, - [ ] tasks'), 'aria-label': label,
      onChange: (e) => setText(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } else if (e.key === 'Escape') { e.stopPropagation(); if (onCancel) onCancel(); else e.target.closest('[data-testid="memos-right"]')?.focus(); } },
      style: { display: 'block', width: '100%', boxSizing: 'border-box', resize: 'vertical', border: 0, outline: 'none', background: 'transparent', color: 'inherit', font: 'inherit', lineHeight: 1.55, padding: '2px 4px' } }),
    files.length ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, padding: '4px 0' } }, files.map((f, i) => h('button', { key: i, type: 'button', title: tr('Remove {0}?', f.name), onClick: () => setFiles(files.filter((_, n) => n !== i)),
      style: { ...plainButton, display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px', border: line, borderRadius: 12, fontSize: 12.5 } }, f.name, h(Icon, { name: 'x', size: 'xs' })))) : null,
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 4, paddingTop: 6, flexWrap: 'wrap' } },
      attachments ? h('input', { ref: chooser, type: 'file', multiple: true, hidden: true, onChange: (e) => { setFiles([...files, ...e.target.files]); e.target.value = ''; } }) : null,
      attachments ? h(ToolbarButton, { icon: 'paperclip', label: tr('Attach a file'), compact: true, onClick: () => chooser.current?.click() }) : null,
      h(ToolbarButton, { icon: 'checkbox', label: tr('Add a task'), compact: true, onClick: task }),
      h('span', { style: { display: 'inline-flex', gap: 2, marginInlineStart: 6 } }, choice('PRIVATE', 'lock', tr('Private')), space ? choice('SPACE', 'users', space) : choice('PROTECTED', 'users', tr('Team'))),
      h('span', { style: { flex: 1 } }),
      onCancel ? h(Button, { size: 'sm', variant: 'ghost', onClick: onCancel }, tr('Cancel')) : null,
      h(Button, { size: 'sm', icon: 'check', busy, disabled: off, onClick: save }, tr('Save'))));
}

function Comments({ memos, memo, who, onCount }) {
  const [list, setList] = useState(null);
  const [text, setText] = useState('');
  const read = () => memos.comments(memo.name).then(async (found) => { await Promise.all(found.map((c) => who.load(c.creator))); setList(found); onCount(found.length); }).catch(() => setList([]));
  useEffect(() => { void read(); }, [memo.name]);
  const send = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    memos.create(text.trim(), memo.visibility, { parent: memo.name, ...(memo.space ? { space: memo.space } : {}) }).then(() => { setText(''); return read(); }).catch(failed(tr('The memo couldn’t be saved.')));
  };
  return h('div', { style: { borderTop: line, marginTop: 10, paddingTop: 8 } },
    list === null ? h(Loading, { label: tr('Loading') }) : list.map((c) => h('div', { key: c.name, style: { display: 'flex', gap: 8, padding: '4px 0' } },
      h(Face, { person: who.of(c.creator), size: 'xs' }),
      h('div', { style: { minWidth: 0, flex: 1 } },
        h('div', { style: { fontSize: 12, color: muted } }, `${who.of(c.creator).name} · ${when(c.createTime)}`),
        h(Text, { content: c.content })))),
    h('form', { onSubmit: send, style: { display: 'flex', gap: 6, marginTop: 4 } },
      h('input', { value: text, onChange: (e) => setText(e.target.value), placeholder: tr('Answer…'), 'aria-label': tr('Answer…'), style: { flex: 1, minWidth: 0, border: line, borderRadius: 16, padding: '6px 12px', background: 'transparent', color: 'inherit', font: 'inherit' } }),
      h(ToolbarButton, { icon: 'send', label: tr('Send'), compact: true, onClick: send })));
}

function Memo({ memos, memo, mine, who, space, onChange, onGone, onTag, onShare, colorOf }) {
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(null);
  const [menu, setMenu] = useState(null);               // the three dots' button, while their menu is open
  const author = who.of(memo.creator);
  const article = useRef(null);
  const edited = useRef(false);
  // Back from the editor, the memo keeps the keys.
  useEffect(() => { if (editing) edited.current = true; else if (edited.current) { edited.current = false; article.current?.focus(); } }, [editing]);
  const archived = memo.state === 'ARCHIVED';
  const change = (fields) => memos.update(memo.name, fields).then(onChange).catch(failed(tr('The change couldn’t be saved.')));
  const remove = async () => {
    const sure = await getApi().ui.confirm({ title: tr('Delete this memo?'), message: tr('It disappears with its answers and files. This can’t be undone.'), confirmLabel: tr('Delete'), danger: true });
    if (sure) memos.remove(memo.name).then(() => onGone(memo.name)).catch(failed(tr('The memo couldn’t be deleted.')));
  };
  if (editing) {
    return h(Editor, { initial: memo.content, visibility: memo.visibility, space: memo.space ? space : undefined, label: tr('Edit'), attachments: false, focus: true, onCancel: () => setEditing(false),
      onSave: (content, visibility) => memos.update(memo.name, { content, visibility }).then((next) => { setEditing(false); onChange(next); }) });
  }
  const answers = count ?? memo.commentCount ?? 0;
  const files = memo.attachments ?? [];
  const secret = memo.visibility === 'PRIVATE';
  const save = (fields) => memos.update(memo.name, fields).then(() => onGone(memo.name)).catch(failed(tr('The change couldn’t be saved.')));
  // Everything that can be done to the memo; its author also says who sees it.
  const items = [
    onShare ? { icon: 'send', label: tr('Send to a conversation'), onClick: () => onShare(memo, menu) } : null,
    mine ? { icon: secret ? 'users' : 'lock', label: !secret ? tr('Make private') : memo.space ? tr('Show to the space') : tr('Show to the team'), onClick: () => change({ visibility: !secret ? 'PRIVATE' : memo.space ? 'SPACE' : 'PROTECTED' }) } : null,
    mine && !archived ? { icon: memo.pinned ? 'pinned-off' : 'pin', label: memo.pinned ? tr('Unpin') : tr('Pin'), onClick: () => change({ pinned: !memo.pinned }) } : null,
    mine && !archived ? { icon: 'pencil', label: tr('Edit'), onClick: () => setEditing(true) } : null,
    mine ? { icon: archived ? 'archive-off' : 'archive', label: archived ? tr('Restore') : tr('Archive'), onClick: () => save({ state: archived ? 'NORMAL' : 'ARCHIVED' }) } : null,
    mine ? { icon: 'trash', label: tr('Delete'), danger: true, onClick: remove } : null,
  ].filter(Boolean);
  // The keys of the memo that has the focus (MemosPage moves it).
  const onKeyDown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const own = mine && !archived;
    const act = {
      e: own ? () => setEditing(true) : null,
      Enter: e.target === e.currentTarget && own ? () => setEditing(true) : null,
      r: () => setOpen(!open),
      p: own ? () => change({ pinned: !memo.pinned }) : null,
      a: mine ? () => save({ state: archived ? 'NORMAL' : 'ARCHIVED' }) : null,
      Delete: mine ? remove : null,
    }[e.key];
    if (act) { e.preventDefault(); act(); }
  };
  return h('article', { ref: article, tabIndex: -1, onKeyDown, 'data-memo': memo.name, style: { ...card, padding: '12px 14px 6px' } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 } },
      h(Face, { person: author, size: 'sm' }),
      h('span', { style: { ...clip, fontWeight: 600 } }, author.name),
      h('span', { style: { fontSize: 12, color: muted, flex: 'none' } }, when(memo.createTime)),
      space ? h('span', { 'data-testid': 'memo-space', style: { ...clip, fontSize: 12, color: muted, border: line, borderRadius: 10, padding: '0 8px' } }, space) : null,
      h('span', { style: { flex: 1 } }),
      memo.pinned ? h('span', { title: tr('Pinned.'), style: { display: 'flex', color: 'var(--color-primary)' } }, h(Icon, { name: 'pinned', size: 'sm' })) : null,
      h('span', { title: secret ? tr('Private') : memo.space ? space : tr('Team'), style: { display: 'flex', color: muted } }, h(Icon, { name: secret ? 'lock' : 'users', size: 'sm' })),
      items.length ? h(ToolbarButton, { icon: 'dots', label: tr('Actions'), compact: true, onClick: (e) => setMenu(menu ? null : e.currentTarget) }) : null,
      menu ? h(Popup, { anchor: menu, label: tr('Actions'), onClose: () => setMenu(null), items }) : null),
    h(Text, { content: memo.content, onToggle: mine && !archived ? (n) => change({ content: toggleTask(memo.content, n) }) : undefined }),
    files.map((f) => h(PICTURE.test(f.type) ? Picture : File, { key: f.name, memos, file: f })),
    memo.tags?.length ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 } }, memo.tags.map((t) => h('button', { key: t, type: 'button', onClick: () => onTag(t), style: { ...plainButton, fontSize: 12.5, color: colorOf(t), background: `color-mix(in srgb, ${colorOf(t)} 12%, transparent)`, borderRadius: 10, padding: '1px 8px' } }, `#${t}`))) : null,
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 2, marginTop: 6 } },
      h('button', { type: 'button', 'aria-expanded': open, onClick: () => setOpen(!open), style: { ...plainButton, display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 6px', fontSize: 12.5, color: muted } },
        h(Icon, { name: 'message-circle', size: 'sm' }), answers ? (answers === 1 ? tr('1 reply') : tr('{0} replies', answers)) : tr('Reply'))),
    open ? h(Comments, { memos, memo, who, onCount: setCount }) : null);
}

const VIEWS = () => [['all', 'notes', tr('All memos')], ['mine', 'user', tr('Mine')], ['team', 'users', tr('From the team')], ['todo', 'checklist', tr('To do')], ['archived', 'archive', tr('Archived')]];

// Each view's icon has its own colour, from the theme's tokens.
const TINT = { notes: 'var(--color-primary)', user: 'var(--color-info, var(--color-primary))', users: 'var(--color-success)', checklist: 'var(--color-warning)', archive: muted, hash: 'var(--color-primary)' };

const NOBODY = { subscribe: () => () => {} };

export function MemosPage({ path } = {}) {
  const narrow = useWidth() < NARROW;
  const memos = useMemo(() => memosApi(getApi()), []);
  const { server, services } = useServer();
  const [me, setMe] = useState(null);
  const [folded, setFolded] = useState(() => tagsFolded);
  useEffect(() => {
    recalledFold ??= Promise.resolve(getApi().storage?.get(TAGS_FOLDED)).then((v) => v === true, () => false);
    let live = true;
    void recalledFold.then((v) => { if (live) { tagsFolded = v; setFolded(v); } });
    return () => { live = false; };
  }, []);
  const keepFolded = (v) => {
    tagsFolded = v; recalledFold = Promise.resolve(v); setFolded(v);
    void Promise.resolve(getApi().storage?.set(TAGS_FOLDED, v, { sync: true })).catch(() => {});
  };
  const [view, setView] = useState('all');
  const [space, setSpace] = useState('');                  // "spaces/x": only its memos, and new ones go there
  const [spaces, setSpaces] = useState([]);
  const [invites, setInvites] = useState([]);
  const [tag, setTag] = useState('');
  const linked = /^\/*tag\/(.+)$/.exec(path ?? '')?.[1];             // konbi: the Tags panel points here
  useEffect(() => { if (linked) { setView('all'); setTag(linked); } }, [linked]);
  const [search, setSearch] = useState('');
  const [list, setList] = useState(null);                 // null: being read; false: not read
  const [more, setMore] = useState('');
  const [all, setAll] = useState(null);                       // every memo of the view (the calendar's), once read
  const [day, setDay] = useState(null);                     // the calendar's chosen day
  const [tags, setTags] = useState([]);
  const [colors, setColors] = useState({});                // konbi's tags: the same colour everywhere
  useEffect(() => { void tagColors(getApi()).then(setColors, () => {}); }, []);
  const colorOf = (name) => colors[hashKey(name)] ?? `var(${tagToken(name)})`;
  const [share, setShare] = useState(null);               // { memo, anchor }
  const [, redraw] = useState(0);
  const people = useRef(new Map());
  const turn = useRef(0);
  const everything = useRef(0);
  const searchSlot = useRef(null);
  // The keys ("/" to search) only reach this page when its frame has the focus: put it on the right
  // column when the page loads and each time it comes into view, unless something there has it.
  const rightColumn = useRef(null);
  useEffect(() => {
    const el = rightColumn.current;
    if (!el) return undefined;
    const take = () => { const now = document.activeElement; if (!now || now === document.body || now === document.documentElement) el.focus({ preventScroll: true }); };
    take();
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const watch = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting)) take(); });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // As in Mail: "/" (and Ctrl+E) go to the search box; Escape there clears it and leaves.
  useEffect(() => {
    const onKey = (e) => {
      const field = searchSlot.current?.querySelector('input');
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName ?? '') || e.target?.isContentEditable;
      if (field && ((e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) || ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'e'))) {
        e.preventDefault(); field.focus(); field.select?.();
      } else if (e.key === 'Escape' && field && e.target === field) { setSearch(''); field.blur(); rightColumn.current?.focus(); }
      else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && !document.querySelector('[role="menu"],[role="dialog"]')) {
        // j and k (or the arrows) from memo to memo, n for a new one, Escape back to the list.
        const step = { j: 1, ArrowDown: 1, k: -1, ArrowUp: -1 }[e.key];
        const memosShown = [...(rightColumn.current?.querySelectorAll('article[data-memo]') ?? [])];
        if (step && memosShown.length) {
          e.preventDefault();
          const at = memosShown.indexOf(document.activeElement?.closest?.('article[data-memo]'));
          const next = memosShown[at < 0 ? 0 : Math.max(0, Math.min(memosShown.length - 1, at + step))];
          next.focus(); next.scrollIntoView?.({ block: 'nearest' });
        } else if (e.key === 'n' || e.key === 'c') {
          const write = rightColumn.current?.querySelector('[data-testid="memo-editor"] textarea');
          if (write) { e.preventDefault(); write.focus(); }
        } else if (e.key === 'Escape') rightColumn.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // The same face as in Chat: its picture, name and colour, for the author Chat knows by the
  // same login. Without Chat (or the person there), Memos' own name and initials.
  const addresses = useSubscription(services?.people ?? NOBODY, () => services?.people.addresses);
  useSubscription(services?.avatars ?? NOBODY, () => services?.avatars.version());
  const inChat = (login) => {
    if (!server || !login) return null;
    const viewer = server.viewerUser;
    const found = viewer?.login === login ? viewer
      : (server.roomList.rooms ?? []).flatMap((r) => r.members ?? []).find((m) => m.login === login);
    if (!found) return null;
    const picture = services.avatars.address(found.id === viewer?.id ? viewer.avatarUrl : server.projection.users.get(found.id)?.user?.avatarUrl ?? found.avatarUrl);
    return person(found.id, found, { addresses, picture });
  };
  const who = {
    of: (name) => {
      const own = people.current.get(name) ?? { name: name?.split('/')[1] ?? '?', email: name ?? '' };
      const chat = inChat(own.login ?? name?.split('/')[1]);
      return chat ? { name: chat.name, email: chat.email, src: chat.src } : own;
    },
    load: (name) => memos.user(name).then((u) => { people.current.set(name, { name: u.displayName || u.username, email: u.email || u.username, login: u.username }); }),
  };

  useEffect(() => { memos.me().then(setMe).catch(() => setList(false)); }, []);
  const readTags = useCallback(() => { if (me) memos.tags(me.name).then(setTags).catch(() => {}); }, [me]);
  const read = useCallback((pageToken) => {
    if (!me) return;
    const mine = ++turn.current;
    if (!pageToken) setList(null);
    memos.list({ view, tag, search, space, me: me.name, pageToken }).then(async (page) => {
      const found = page.memos ?? [];
      await Promise.all(found.map((m) => who.load(m.creator)));
      if (mine !== turn.current) return;
      setList((before) => (pageToken && before ? [...before, ...found] : found));
      setMore(page.nextPageToken ?? '');
      redraw((n) => n + 1);
    }).catch(() => { if (mine === turn.current) setList(false); });
  }, [me, view, tag, search, space]);
  const readAll = useCallback(() => {
    if (!me) return;
    const mine = ++everything.current;
    memos.all({ view, tag, search, space, me: me.name }).then(async (found) => {
      await Promise.all([...new Set(found.map((m) => m.creator))].map((name) => who.load(name).catch(() => {})));
      if (mine === everything.current) { setAll(found); redraw((n) => n + 1); }
    }).catch(() => { if (mine === everything.current) setAll([]); });
  }, [me, view, tag, search, space]);
  useEffect(() => { const timer = setTimeout(() => readAll(), search ? 300 : 0); return () => clearTimeout(timer); }, [readAll]);
  // Words are looked for once the typing pauses.
  useEffect(() => { const timer = setTimeout(() => read(), search ? 300 : 0); return () => clearTimeout(timer); }, [read]);
  useEffect(() => { readTags(); }, [readTags]);
  // A Memos without spaces (or unreachable) just shows none.
  const readSpaces = useCallback(() => {
    if (!me) return;
    memos.spaces().then(setSpaces).catch(() => {});
    memos.invitations(me.name).then(setInvites).catch(() => {});
  }, [me]);
  useEffect(() => { readSpaces(); }, [readSpaces]);
  const answer = (invite, yes) => (yes ? memos.accept(invite.name) : memos.decline(invite.name))
    .then(() => { setInvites((l) => l.filter((i) => i.name !== invite.name)); readSpaces(); read(); readAll(); })
    .catch(failed(tr('The invitation couldn’t be answered.')));
  const titleOf = (name) => (name ? spaces.find((s) => s.name === name)?.title ?? name.split('/')[1] : undefined);

  const changed = (next) => { setList((l) => l && l.map((m) => (m.name === next.name ? next : m))); setAll((l) => l && l.map((m) => (m.name === next.name ? next : m))); readTags(); };
  const gone = (name) => {
    // The keys go on to the memo that takes its place.
    const shownNow = [...(rightColumn.current?.querySelectorAll('article[data-memo]') ?? [])];
    const at = shownNow.findIndex((el) => el.dataset.memo === name);
    const next = shownNow[at + 1] ?? shownNow[at - 1];
    setTimeout(() => (next?.isConnected ? next : rightColumn.current)?.focus(), 0);
    setList((l) => l && l.filter((m) => m.name !== name)); setAll((l) => l && l.filter((m) => m.name !== name)); readTags();
  };
  const create = async (content, visibility, files) => {
    const made = await memos.create(content, visibility, space ? { space } : {});
    for (const file of files) await memos.attach(made.name, file).catch(failed(tr('{0} couldn’t be attached.', file.name)));
    setView('all'); setTag(''); setSearch(''); setDay(null);
    read(); readAll(); readTags();
  };

  const rooms = () => (server?.roomList.rooms ?? []).filter((r) => r.viewerIsMember).map((r) => ({
    icon: r.type === DM ? 'user' : 'hash', label: r.type === DM ? direct(r, server.viewerId).name : r.name,
    onClick: () => {
      void services.outbox.send({ roomId: r.id, body: `📝 ${forChat(share.memo.content)}`.slice(0, SHARED_MOST) });
      getApi().toast.success(tr('Sent to the conversation.'));
    },
  }));

  const sameDay = (m) => { const d = new Date(m.createTime); return d.getFullYear() === day.getFullYear() && d.getMonth() === day.getMonth() && d.getDate() === day.getDate(); };
  const visible = day && all ? all.filter(sameDay) : list;
  const calendar = h(MemosCalendar, { locale: getApi().i18n?.locale || undefined, stamps: (all ?? []).map((m) => new Date(m.createTime)), value: day, onChange: setDay });
  const views = VIEWS();
  // Memos counts one's own tags only; those of the team's memos on screen are listed too.
  const shown = new Map((list || []).flatMap((m) => (m.tags ?? []).map((t) => [t, null])));
  for (const [name, count] of tags) shown.set(name, count);
  if (tag && !shown.has(tag)) shown.set(tag, null);
  const allTags = [...shown].sort((a, b) => a[0].localeCompare(b[0]));
  const pick = (id) => { setView(id); setTag(''); setSpace(''); };
  const enter = (name) => { setView('all'); setTag(''); setDay(null); setSpace(name); };
  const heading = tag ? `#${tag}` : titleOf(space) ?? (views.find(([id]) => id === view) ?? views[0])[2];
  const row = (key, icon, label, active, onClick, extra, color) => h('button', { key, type: 'button', onClick, 'aria-current': active ? 'page' : undefined,
    // As Drive's and Photos' menu rows.
    style: { ...plainButton, display: 'flex', alignItems: 'center', gap: 10, width: '100%', boxSizing: 'border-box', padding: '7px 12px 7px 14px', fontSize: 14, color: active ? 'var(--color-primary)' : 'var(--color-foreground)', background: active ? mix('--color-primary', 12) : 'transparent', fontWeight: active ? 500 : 400 } },
  h('span', { style: { display: 'flex', justifyContent: 'center', width: 16, color: color ?? (active ? 'var(--color-primary)' : TINT[icon] ?? muted) } }, h(Icon, { name: icon, size: 'md' })), h('span', { style: { ...clip, flex: 1 } }, label), extra ? h('span', { style: { fontSize: 12, color: muted } }, extra) : null);
  const searchBox = h(SearchInput, { value: search, onChange: setSearch, placeholder: tr('Search the memos'), label: tr('Search the memos'), className: 'w-full', shortcut: '/' });

  const column = narrow ? null : h('nav', { 'aria-label': tr('Memos'), style: { flex: '0 0 256px', display: 'flex', flexDirection: 'column', borderInlineEnd: line, minWidth: 0, background: 'var(--color-secondary, var(--color-background))' } },
    h('div', { style: { display: 'flex', alignItems: 'center', height: 56, boxSizing: 'border-box', flex: 'none', padding: '0 16px', borderBottom: line } }, h('h2', { style: { margin: 0, fontSize: 21, fontWeight: 700 } }, tr('Memos'))),
    h('div', { style: { flex: 1, overflowY: 'auto' } },
      calendar,
      views.map(([id, icon, label]) => row(id, icon, label, view === id && !tag && !space, () => pick(id))),
      spaces.length ? h('div', { style: { padding: '14px 16px 4px', fontWeight: 700, fontSize: 13 } }, tr('Spaces')) : null,
      spaces.map((s) => row(s.name, 'users', s.title, space === s.name, () => enter(s.name))),
      // Section headings are words only (lip, 2026-12-14); the tags fold, and stay folded with the account.
      allTags.length ? h('button', { type: 'button', 'data-testid': 'fold-memo-tags', 'aria-expanded': !folded, onClick: () => keepFolded(!folded),
        style: { ...plainButton, display: 'flex', alignItems: 'center', gap: 6, width: '100%', boxSizing: 'border-box', padding: '20px 12px 4px', fontWeight: 600, fontSize: 14, lineHeight: '20px', color: 'var(--color-foreground)' } },
        h(Icon, { name: folded ? 'chevron-right' : 'chevron-down', size: 'xs' }), tr('Tags')) : null,
      // No list of keys here (lip, 2026-12-15): the keys still work.
      folded ? null : allTags.map(([name, count]) => row(`#${name}`, 'tag', name, tag === name, () => { setView('all'); setTag(tag === name ? '' : name); }, count, colorOf(name)))));

  // On a phone: the five views fit one line, by their short names; the tags wrap under them.
  const chip = (id, label, active, onClick, more) => h('button', { key: id, type: 'button', 'aria-pressed': active, onClick, style: { ...plainButton, padding: '4px 10px', borderRadius: 16, fontSize: 13, border: `1px solid ${active ? 'transparent' : 'var(--color-border)'}`, background: active ? mix('--color-success', 22) : 'transparent', ...more } }, label);
  const short = { all: tr('All'), mine: tr('Mine'), team: tr('Team'), todo: tr('To do'), archived: tr('Archived') };
  const chips = narrow ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } }, searchBox,
    h('div', { 'data-testid': 'memo-views', style: { display: 'flex', gap: 4 } }, views.map(([id]) => chip(id, short[id], view === id && !tag && !space, () => pick(id), { flex: '1 1 auto', minWidth: 0, padding: '4px 4px', textAlign: 'center', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }))),
    spaces.length ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } }, spaces.map((s) => chip(s.name, s.title, space === s.name, () => (space === s.name ? pick('all') : enter(s.name))))) : null,
    allTags.length ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } }, allTags.map(([name]) => chip(`#${name}`, [h('span', { key: 'h', style: { display: 'inline-flex', verticalAlign: '-2px', marginInlineEnd: 4, color: colorOf(name) } }, h(Icon, { name: 'tag', size: 'xs' })), name], tag === name, () => { setView('all'); setTag(tag === name ? '' : name); }))) : null) : null;

  return h('div', { 'data-testid': 'memos', style: { display: 'flex', height: '100%', background: 'var(--color-background)', color: 'var(--color-foreground)', fontSize: 14 } },
    h(MessageStyles),
    h('style', null, CSS),
    column,
    h('div', { ref: rightColumn, tabIndex: -1, 'data-testid': 'memos-right', style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', outline: 'none' } },
    h(ShellBar, { on: narrow, lead: 'none', title: [heading, day ? new Intl.DateTimeFormat(getApi().i18n?.locale || undefined, { dateStyle: 'long' }).format(day) : null].filter(Boolean).join(' · '), bar: 'header', barProps: { 'data-testid': 'memos-header', style: { display: 'flex', alignItems: 'center', gap: 8, height: 56, flex: 'none', boxSizing: 'border-box', padding: '0 14px', borderBottom: line, fontWeight: 600, fontSize: 15 } } },
      h('h1', { style: { ...clip, margin: 0, fontSize: 15, fontWeight: 600, flex: 1 } }, [heading, day ? new Intl.DateTimeFormat(getApi().i18n?.locale || undefined, { dateStyle: 'long' }).format(day) : null].filter(Boolean).join(' · ')),
      narrow ? null : h('div', { ref: searchSlot, style: { flex: '0 1 360px', minWidth: 160, fontWeight: 400, fontSize: 14 } }, searchBox)),
    h('div', { className: 'chat-wall', 'data-testid': 'memos-wall', style: { flex: 1, minHeight: 0, overflowY: 'auto', ...season() } },
      h('div', { style: { maxWidth: 680, margin: '0 auto', padding: narrow ? 8 : '16px 16px 40px', display: 'flex', flexDirection: 'column', gap: 12 } },
        chips,
        invites.map((i) => h('div', { key: i.name, 'data-testid': 'space-invitation', style: { ...card, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '10px 14px' } },
          h(Icon, { name: 'users', size: 'sm' }),
          h('span', { style: { flex: 1, minWidth: 160 } }, tr('You are invited to the space “{0}”.', i.space?.title ?? i.name.split('/')[1])),
          h(Button, { size: 'sm', variant: 'ghost', onClick: () => answer(i, false) }, tr('Decline')),
          h(Button, { size: 'sm', icon: 'check', onClick: () => answer(i, true) }, tr('Accept')))),
        view === 'archived' ? null : h(Editor, { key: space, label: tr('New memo'), space: titleOf(space), visibility: space ? 'SPACE' : 'PRIVATE', onSave: create }),
        visible === null ? h(Loading, { label: tr('Loading') })
          : visible === false ? h(EmptyState, { icon: 'alert-triangle', title: tr('The memos couldn’t be read.'), actions: h(Button, { icon: 'refresh', onClick: () => read() }, tr('Retry')) })
            : !visible.length ? h(EmptyState, { icon: 'notes', title: search || tag || day || view !== 'all' ? tr('Nothing here.') : tr('No memos yet'), compact: true })
              : visible.map((m) => h(Memo, { key: m.name, memos, memo: m, mine: m.creator === me?.name, who, colorOf, space: titleOf(m.space), onChange: changed, onGone: gone, onTag: (t) => { setView('all'); setTag(t); }, onShare: server && services ? (memo, anchor) => setShare({ memo, anchor }) : undefined })),
        list && more && !day ? h(Button, { variant: 'outline', onClick: () => read(more) }, tr('Show more')) : null))),
    share ? h(Popup, { anchor: share.anchor, label: tr('Send to a conversation'), onClose: () => setShare(null), items: rooms() }) : null);
}

// A memo's text: its task lines apart from the rest, and the memos made from a message or
// an e-mail. Plain strings in and out.
import { tr } from './i18n.js';

const TASK = /^(\s*)[-*+] \[( |x|X)\] (.*)$/;
const FENCE = /^\s*(```|~~~)/;
const MOST = 6000;

/** [{ kind: 'text', text } | { kind: 'task', line, done, depth, text }], in order. */
export function blocks(content) {
  const out = [];
  let text = [];
  let fenced = false;
  const flush = () => { if (text.join('').trim()) out.push({ kind: 'text', text: text.join('\n') }); text = []; };
  String(content ?? '').split('\n').forEach((line, i) => {
    if (FENCE.test(line)) fenced = !fenced;
    const task = !fenced && TASK.exec(line);
    if (!task) { text.push(line); return; }
    flush();
    out.push({ kind: 'task', line: i, done: task[2] !== ' ', depth: Math.floor(task[1].length / 2), text: task[3] });
  });
  flush();
  return out;
}

/** The content with the task on that line ticked or unticked. */
export function toggleTask(content, line) {
  const lines = String(content).split('\n');
  const task = TASK.exec(lines[line] ?? '');
  if (task) lines[line] = lines[line].replace(/\[( |x|X)\]/, task[2] === ' ' ? '[x]' : '[ ]');
  return lines.join('\n');
}

/** A memo as a chat message, which has no headings or task boxes: ☐ and ☑ stand for them. */
export const forChat = (content) => blocks(content).map((b) => (b.kind === 'task' ? `${'  '.repeat(b.depth)}${b.done ? '☑' : '☐'} ${b.text}`
  : b.text.replace(/^#{1,6}[ \t]+(.*)$/gm, '**$1**').trim())).join('\n');

const quote = (text) => String(text ?? '').trim().slice(0, MOST).split('\n').map((l) => `> ${l}`).join('\n');

/** A memo that keeps a chat message: who said it, where and when. */
export const fromMessage = ({ body, author, place, when }) => `${quote(body)}\n\n— ${author}, ${place}, ${when}`;

/** A memo that keeps an e-mail: its subject, sender and the start of its text. */
export function fromMail(email, when) {
  const from = email.from?.[0];
  const text = String(email.text || email.preview || '').replace(/\n{3,}/g, '\n\n').trim();
  return `**${email.subject || tr('(no subject)')}**\n${tr('From {0}', from?.name ? `${from.name} (${from.email})` : from?.email ?? '?')}${when ? `, ${when}` : ''}\n\n${quote(text.slice(0, 1500))}${text.length > 1500 ? '\n> …' : ''}\n\n#mail`;
}

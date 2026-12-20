import { describe, expect, it, vi } from 'vitest';
import { filterFor, hasMemos, memosApi } from '../src/lib/memos.js';
import { blocks, forChat, fromMail, fromMessage, toggleTask } from '../src/lib/memo-text.js';

describe('memos', () => {
  it('asks for memos, never comments, as each view wants them', () => {
    expect(filterFor()).toBe('parent == null');
    expect(filterFor({ view: 'mine', me: 'users/a' })).toBe('parent == null && creator == "users/a"');
    expect(filterFor({ tag: 'x"y', search: ' deux mots ' })).toBe('parent == null && tag in ["x\\"y"] && content.contains("deux mots")');
  });
  it('reads task lines apart, not those in code', () => {
    const content = 'Liste\n- [ ] un\n- [x] deux\n```\n- [ ] code\n```';
    expect(blocks(content).map((b) => b.kind)).toEqual(['text', 'task', 'task', 'text']);
    expect(toggleTask(content, 1).split('\n')[1]).toBe('- [x] un');
    expect(toggleTask(content, 2).split('\n')[2]).toBe('- [ ] deux');
    expect(toggleTask(content, 0)).toBe(content);
  });
  it('writes a memo as a chat message', () => {
    expect(forChat('# Lundi\n- [ ] un\n- [x] deux\nfin #tag')).toBe('**Lundi**\n☐ un\n☑ deux\nfin #tag');
  });
  it('keeps a message and an e-mail as quoted text', () => {
    expect(fromMessage({ body: 'a\nb', author: 'Ana', place: '#g', when: 'x' })).toBe('> a\n> b\n\n— Ana, #g, x');
    const memo = fromMail({ subject: 'Devis', from: [{ name: 'Bo', email: 'bo@x.test' }], text: 'Bonjour' }, 'hier');
    expect(memo).toContain('**Devis**');
    expect(memo).toContain('> Bonjour');
    expect(memo.endsWith('#mail')).toBe(true);
  });
  it('is there only with its key, and calls through the proxy', async () => {
    expect(await hasMemos({ proxy: { accounts: async () => [] } })).toBe(false);
    const fetch = vi.fn(async () => ({ status: 200, body: '{"name":"memos/1"}' }));
    const api = { proxy: { accounts: async () => [{ credentialId: 'memos', connected: true, origin: 'http://memos:5230' }], fetch } };
    await memosApi(api).create('note');
    expect(fetch).toHaveBeenCalledWith('memos', 'http://memos:5230/api/memos', expect.objectContaining({ method: 'POST', body: '{"content":"note","visibility":"PRIVATE","state":"NORMAL"}' }));
  });
});

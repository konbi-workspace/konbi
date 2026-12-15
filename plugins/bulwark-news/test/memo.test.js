import { describe, expect, it } from 'vitest';
import { firstPicture, hasMemos, memoText, publishMemo } from '../src/lib/memo.js';

const article = { title: 'A title', source: 'The paper', blocks: [{ type: 'h', runs: [{ t: 'Head' }] }, { type: 'p', runs: [{ t: 'First ' }, { t: 'lines.' }] }] };

describe('an article as a memo', () => {
  it('keeps its title, source, first lines and address', () => {
    expect(memoText(article, 'https://x.test/a')).toBe('**A title**\n\nThe paper\n\n> First lines.\n\nhttps://x.test/a\n\n#feed');
    expect(memoText({ blocks: [{ type: 'p', runs: [{ t: 'y'.repeat(2000) }] }] }, 'u').length).toBeLessThan(700);
  });
  it('is saved for the person alone, and only with a key', async () => {
    const sent = [];
    const api = { proxy: {
      accounts: async () => [{ credentialId: 'memos', connected: true, origin: 'http://memos:5230/' }],
      fetch: async (...a) => { sent.push(a); return { status: 200 }; },
    } };
    await publishMemo(api, article, 'https://x.test/a');
    expect(sent[0][1]).toBe('http://memos:5230/api/memos');
    expect(JSON.parse(sent[0][2].body).visibility).toBe('PRIVATE');
    expect(await hasMemos({ proxy: { accounts: async () => [] } })).toBe(false);
  });
  it('takes the first picture along, and keeps the text when it fails', async () => {
    const pictured = { ...article, blocks: [{ type: 'img', id: 'abc' }, ...article.blocks, { type: 'img', id: 'def' }] };
    expect(firstPicture(pictured)).toBe('abc');
    expect(firstPicture(article)).toBe(null);
    const sent = [];
    const api = { proxy: {
      accounts: async () => [{ credentialId: 'memos', connected: true, origin: 'http://memos:5230' }],
      fetch: async (...a) => { sent.push(a); return { status: 200, body: JSON.stringify({ name: 'memos/1' }) }; },
    } };
    await publishMemo(api, pictured, 'u', async (key) => (key === 'abc' ? new Uint8Array([1, 2, 3]) : null));
    expect(sent[1][1]).toBe('http://memos:5230/api/attachments');
    expect(JSON.parse(sent[1][2].body)).toMatchObject({ memo: 'memos/1', type: 'image/jpeg', content: 'AQID' });
    sent.length = 0;
    await publishMemo(api, pictured, 'u', async () => { throw new Error('gone'); });
    expect(sent.length).toBe(1);
  });
});

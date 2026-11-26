import { describe, expect, it } from 'vitest';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { adminServer, approveServer, connectWithKey as connect, disconnect, getConnection, pollFlow, startFlow } from '../src/lib/connection.js';

const listing = async () => ({ status: 200, ok: true, headers: {}, body: [{ name: 'a', mode: 420, size: 1 }] });

describe('connection', () => {
  it('reads the admin server from the config', async () => {
    expect(await adminServer(fakeApi({ handlers: { 'config.get': async () => ({ serverUrl: 'files.example.com/' }) } }))).toBe('https://files.example.com');
    expect(await adminServer(fakeApi({ handlers: { 'config.get': async () => { throw new Error('no'); } } }))).toBe(null);
  });

  it('connects in password mode with the fixed server, then checks the key', async () => {
    const api = fakeApi({ handlers: {
      'proxy.connect': async () => ({ connected: true, origin: 'https://files.example.com' }),
      'proxy.fetch': listing,
    } });
    const conn = await connect(api, { fixedServer: 'https://files.example.com' });
    expect(api.calls('proxy.connect')[0].args).toEqual(['sftpgo', { mode: 'password', server: 'https://files.example.com' }]);
    expect(conn).toEqual({ origin: 'https://files.example.com', entries: 1 });
  });

  it('returns null when the user cancels', async () => {
    const api = fakeApi({ handlers: { 'proxy.connect': async () => ({ connected: false }) } });
    expect(await connect(api)).toBe(null);
    expect(api.calls('proxy.fetch')).toHaveLength(0);
  });

  it('forgets a key SFTPGo refuses', async () => {
    const api = fakeApi({ handlers: {
      'proxy.connect': async () => ({ connected: true, origin: 'https://f.example' }),
      'proxy.fetch': async () => ({ status: 400, ok: false, headers: {}, body: '{"error":"the provided api key is not valid"}' }),
    } });
    await expect(connect(api)).rejects.toMatchObject({ code: 'auth' });
    expect(api.calls('proxy.disconnect')[0].args).toEqual(['sftpgo']);
  });

  it('refuses a key for another server than the admin fixed', async () => {
    const api = fakeApi({ handlers: { 'proxy.connect': async () => ({ connected: true, origin: 'https://evil.example' }) } });
    await expect(connect(api, { fixedServer: 'https://files.example.com' })).rejects.toMatchObject({ code: 'wrong_server' });
    expect(api.calls('proxy.disconnect')).toHaveLength(1);
    const api2 = fakeApi({ handlers: { 'proxy.accounts': async () => [{ credentialId: 'sftpgo', connected: true, origin: 'https://evil.example' }] } });
    await expect(getConnection(api2, { fixedServer: 'https://files.example.com' })).rejects.toMatchObject({ code: 'wrong_server' });
  });

  it('finds the stored account', async () => {
    const api = fakeApi({ handlers: { 'proxy.accounts': async () => [{ credentialId: 'other', connected: true, origin: 'https://x' }, { credentialId: 'sftpgo', connected: true, origin: 'https://f' }] } });
    expect(await getConnection(api, { fixedServer: null })).toEqual({ origin: 'https://f' });
    expect(await getConnection(fakeApi({ handlers: { 'proxy.accounts': async () => [] } }), { fixedServer: null })).toBe(null);
  });
});

describe('sign-in flow', () => {
  const O = 'https://files.example.com';
  const flowAnswer = { login_url: `${O}/konbi-connect/approve?flow=f1`, poll_endpoint: `${O}/konbi-connect/poll`, poll_token: 'tok', code: 'ABCD-EFGH' };

  it('approves the server in signin mode', async () => {
    const api = fakeApi({ handlers: { 'proxy.connect': async () => ({ connected: false, origin: O }) } });
    expect(await approveServer(api, { fixedServer: O })).toBe(O);
    expect(api.calls('proxy.connect')[0].args).toEqual(['sftpgo', { mode: 'signin', server: O }]);
  });

  it('starts a flow and checks its addresses stay on the server', async () => {
    let body = flowAnswer;
    const api = fakeApi({ handlers: { 'proxy.fetch': async () => ({ status: 200, ok: true, headers: {}, body: JSON.stringify(body) }) } });
    expect(await startFlow(api, O)).toEqual({ loginUrl: flowAnswer.login_url, endpoint: flowAnswer.poll_endpoint, token: 'tok', code: 'ABCD-EFGH' });
    const [, url, init] = api.calls('proxy.fetch')[0].args;
    expect([url, init.method]).toEqual([`${O}/konbi-connect/flow`, 'POST']);
    body = { ...flowAnswer, poll_endpoint: 'https://evil.example/poll' };
    await expect(startFlow(api, O)).rejects.toMatchObject({ code: 'blocked' });
  });

  it('says when the server has no connect service', async () => {
    const api = fakeApi({ handlers: { 'proxy.fetch': async () => ({ status: 404, ok: false, headers: {}, body: '' }) } });
    await expect(startFlow(api, O)).rejects.toMatchObject({ code: 'no_signin' });
  });

  it('polls with capture until the key is captured', async () => {
    const answers = [{ status: 404, ok: false, body: '{"status":"pending"}' }, { status: 404, ok: false, body: '' }, { status: 200, ok: true, body: '{"captured":true}' }];
    const api = fakeApi({ handlers: { 'proxy.fetch': async () => ({ headers: {}, ...answers.shift() }) } });
    const sleeps = [];
    await pollFlow(api, { endpoint: `${O}/konbi-connect/poll`, token: 'tok' }, { sleep: async (ms) => sleeps.push(ms) });
    expect(sleeps).toHaveLength(2);
    const [, url, init] = api.calls('proxy.fetch')[0].args;
    expect(url).toBe(`${O}/konbi-connect/poll`);
    expect(JSON.parse(init.body)).toEqual({ token: 'tok' });
    expect(init.capture).toEqual({ secret: 'api_key', username: 'username' });
  });

  it('stops on denied, expired, timeout and cancel', async () => {
    const one = (status) => fakeApi({ handlers: { 'proxy.fetch': async () => ({ status, ok: false, headers: {}, body: '' }) } });
    const flow = { endpoint: `${O}/p`, token: 't' };
    await expect(pollFlow(one(403), flow)).rejects.toMatchObject({ code: 'denied' });
    await expect(pollFlow(one(410), flow)).rejects.toMatchObject({ code: 'login_expired' });
    let t = 0;
    await expect(pollFlow(one(404), flow, { sleep: async () => {}, now: () => (t += 400000) })).rejects.toMatchObject({ code: 'login_expired' });
    const ctrl = new AbortController(); ctrl.abort();
    await expect(pollFlow(one(404), flow, { signal: ctrl.signal })).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('revokes the key on the server before forgetting it', async () => {
    const api = fakeApi({ handlers: {
      'proxy.accounts': async () => [{ credentialId: 'sftpgo', connected: true, origin: O }],
      'proxy.fetch': async () => ({ status: 200, ok: true, headers: {}, body: '{"revoked":true}' }),
    } });
    await disconnect(api);
    const [, url, init] = api.calls('proxy.fetch')[0].args;
    expect([url, init.method]).toEqual([`${O}/konbi-connect/revoke`, 'POST']);
    expect(api.calls('proxy.disconnect')).toHaveLength(1);
  });
});

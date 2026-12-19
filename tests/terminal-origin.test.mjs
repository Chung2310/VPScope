import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import WebSocket from 'ws';
import { attachTerminalWebSocket } from '../dist/server/terminal.js';

test('terminal and logs enforce origin and access before SSH', async (t) => {
  delete process.env.VPSCOPE_TERMINAL_ORIGINS;
  delete process.env.VPSCOPE_PUBLIC_ORIGIN;
  const server = createServer();
  let signedIn = true;
  const close = attachTerminalWebSocket(server,
    async () => signedIn ? { ownerId: 'owner', userId: 'user' } : null,
    async () => null, async () => false);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { close(); server.close(); });

  const host = '192.0.2.10:4173';
  function upgrade(origin, path = 'terminal') {
    return new Promise((resolve, reject) => {
      const url = `ws://127.0.0.1:${server.address().port}/api/v1/servers/demo/${path}`;
      const ws = new WebSocket(url, { headers: { Host: host }, origin, handshakeTimeout: 3000 });
      ws.on('error', reject);
      ws.once('open', () => { resolve(101); ws.close(); });
      ws.once('unexpected-response', (_, res) => { res.resume(); resolve(res.statusCode); });
    });
  }
  assert.equal(await upgrade('http://' + host), 101);
  assert.equal(await upgrade('http://' + host, 'containers/abcdef123456/logs'), 101);
  for (const origin of [undefined, 'null', 'https://' + host, 'http://192.0.2.10:5000', 'http://192.0.2.11:4173']) {
    assert.equal(await upgrade(origin), 403);
  }
  signedIn = false;
  assert.equal(await upgrade('http://' + host), 401);
  signedIn = true;
  process.env.VPSCOPE_PUBLIC_ORIGIN = 'https://dashboard.example';
  assert.equal(await upgrade('http://' + host), 403);
  assert.equal(await upgrade('https://dashboard.example'), 101);
  process.env.VPSCOPE_TERMINAL_ORIGINS = 'https://terminal.example';
  assert.equal(await upgrade('https://dashboard.example'), 403);
  assert.equal(await upgrade('https://terminal.example'), 101);
});

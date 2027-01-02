import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { WebSocket, WebSocketServer } from 'ws';
import { attachHub } from '../src/server/hub.ts';

test('在线人数：同一浏览器算一人，关闭后减去', async () => {
  const wss = new WebSocketServer({ port: 0 });
  attachHub(wss);
  await once(wss, 'listening');
  const open = async (uid: string) => {
    const ws = new WebSocket(`ws://localhost:${(wss.address() as AddressInfo).port}`);
    await once(ws, 'open');
    const hello = once(ws, 'message');
    ws.send(JSON.stringify({ t: 'hello', uid: uid.repeat(16), name: uid }));
    await hello;
    return ws;
  };
  const online = async (ws: WebSocket) => {
    const reply = once(ws, 'message');
    ws.send(JSON.stringify({ t: 'ping', at: 0 }));
    return JSON.parse(String((await reply)[0])).online;
  };
  const a = await open('a');
  assert.equal(await online(a), 1);
  const b = await open('b');
  assert.equal(await online(a), 2);
  const a2 = await open('a'); // 同一浏览器的另一个窗口
  assert.equal(await online(a2), 2);
  const [server] = [...wss.clients].slice(1); // b 在服务端的连接
  const closed = once(server, 'close');
  b.close();
  await closed;
  assert.equal(await online(a2), 1);
  for (const ws of wss.clients) ws.terminate();
  wss.close();
});

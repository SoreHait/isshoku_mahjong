// 连接管理：凭 uid（存于 cookie）识别玩家，断线后可恢复到原来的房间
import { randomInt } from 'node:crypto';
import type { WebSocket, WebSocketServer } from 'ws';
import type { ClientMsg, ServerMsg } from '../shared/types.ts';
import { Room, type Client } from './room.ts';

const EMPTY_ROOM_MS = 30 * 60 * 1000;
const PING_MS = 20000;

const clients = new Map<string, Client>();
const rooms = new Map<string, Room>();

/** 在线人数：同一浏览器只算一人 */
const onlineCount = () => [...clients.values()].filter((c) => c.send).length;

function newCode(): string {
  for (;;) {
    const code = String(randomInt(10000, 100000));
    if (!rooms.has(code)) return code;
  }
}

function handle(c: Client, m: ClientMsg): void {
  const fail = (message: string) => c.send?.({ t: 'error', message });
  switch (m.t) {
    case 'create': {
      if (c.room) return;
      const room = new Room(newCode());
      rooms.set(room.code, room);
      room.join(c);
      return;
    }
    case 'join': {
      if (c.room) return;
      const room = rooms.get(String(m.code));
      const error = room ? room.join(c) : '没有这个房间，请核对房间码';
      if (error) fail(error);
      return;
    }
    case 'leave': {
      const room = c.room;
      room?.leave(c);
      if (room && !room.members.length) rooms.delete(room.code);
      return;
    }
    case 'options': c.room?.setOptions(c, m.options); return;
    case 'resetScores': c.room?.resetScores(c); return;
    case 'start': c.room?.start(c); return;
    case 'act': c.room?.act(c, m.id, m.action); return;
  }
}

function onConnection(ws: WebSocket & { alive?: boolean }): void {
  let client: Client | null = null;
  const send = (m: ServerMsg) => ws.send(JSON.stringify(m));
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => ws.terminate());
  ws.on('message', (raw) => {
    let m: ClientMsg;
    try { m = JSON.parse(String(raw)); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'ping') { send({ t: 'pong', at: m.at, online: onlineCount() }); return; }
    if (m.t === 'hello') {
      if (typeof m.uid !== 'string' || m.uid.length < 16) return;
      const name = String(m.name).trim().slice(0, 12) || '无名雀士';
      const known = clients.get(m.uid);
      if (known?.send && known.send !== send) known.send({ t: 'error', message: '已在另一个窗口打开，本窗口不再更新' });
      client = known ?? { uid: m.uid, name, send, room: null };
      client.name = name;
      client.send = send;
      clients.set(m.uid, client);
      if (client.room) client.room.refresh(client);
      else send({ t: 'lobby' });
      return;
    }
    if (client?.send === send) {
      try { handle(client, m); } catch (e) { console.error('处理消息出错', m, e); }
    }
  });
  ws.on('close', () => {
    if (client?.send !== send) return;
    client.send = null;
    if (client.room) client.room.refresh(client);
    else clients.delete(client.uid);
  });
}

export function attachHub(wss: WebSocketServer): void {
  wss.on('connection', onConnection);
  setInterval(() => {
    for (const ws of wss.clients as Set<WebSocket & { alive?: boolean }>) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      ws.ping();
    }
    for (const room of rooms.values()) {
      if (room.playing || !room.emptySince || Date.now() - room.emptySince < EMPTY_ROOM_MS) continue;
      for (const m of room.members) clients.delete(m.uid);
      rooms.delete(room.code);
    }
  }, PING_MS).unref();
}

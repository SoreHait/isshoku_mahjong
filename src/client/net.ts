// 连接与身份。uid 与名字存在 cookie 中，断线自动重连。
import type { ClientMsg, ServerMsg } from '../shared/types.ts';

const YEAR = 365 * 24 * 3600;
function cookie(name: string): string | null {
  const m = document.cookie.split('; ').find((c) => c.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
}
function setCookie(name: string, value: string): void {
  document.cookie = `${name}=${encodeURIComponent(value)}; max-age=${YEAR}; path=/; samesite=lax`;
}

function uid(): string {
  let id = cookie('uid');
  if (!id) {
    id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    setCookie('uid', id);
  }
  return id;
}

export function playerName(): string {
  let name = cookie('name');
  if (!name) {
    name = `雀士${1000 + Math.floor(Math.random() * 9000)}`;
    setCookie('name', name);
  }
  return name;
}

let ws: WebSocket;
export function send(m: ClientMsg): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
}
export function rename(name: string): void {
  setCookie('name', name);
  send({ t: 'hello', uid: uid(), name });
}

export function connect(onMessage: (m: ServerMsg) => void, onStatus: (online: boolean) => void): void {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => {
    onStatus(true);
    send({ t: 'hello', uid: uid(), name: playerName() });
  };
  ws.onmessage = (e) => onMessage(JSON.parse(e.data));
  ws.onclose = () => {
    onStatus(false);
    setTimeout(() => connect(onMessage, onStatus), 1500);
  };
}

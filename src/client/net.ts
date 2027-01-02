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

// 连接质量：定时探测。网页看不到真正的丢包（TCP 会自动重传），丢包的表现是延迟突增，
// 故比近期最低延迟慢 RESEND_MS 以上（重传至少约需这么久）或没有回应的探测记作 loss。
const PROBE_MS = 2000;
const PROBES = 30;
const RESEND_MS = 200;
let probes: { at: number; rtt: number | null }[] = [];

export interface Quality { ping: number; loss: number } // 毫秒、百分比
function quality(): Quality | null {
  const rtts = probes.flatMap((p) => p.rtt ?? []);
  if (!rtts.length) return null;
  const limit = Math.min(...rtts) + RESEND_MS;
  const due = probes.filter((p) => p.rtt !== null || performance.now() - p.at > limit);
  const lost = due.filter((p) => p.rtt === null || p.rtt > limit).length;
  return { ping: Math.round(rtts.at(-1)!), loss: Math.round(lost / due.length * 100) };
}

/** 定时探测并报告连接质量；未连接或尚无结果时为 null */
export function watchQuality(onQuality: (q: Quality | null) => void): void {
  setInterval(() => {
    onQuality(ws.readyState === WebSocket.OPEN ? quality() : null);
    if (ws.readyState !== WebSocket.OPEN || document.hidden) return; // 后台标签页的计时不准
    const at = performance.now();
    probes = [...probes, { at, rtt: null }].slice(-PROBES);
    send({ t: 'ping', at });
  }, PROBE_MS);
}

export function connect(onMessage: (m: ServerMsg) => void, onStatus: (online: boolean) => void): void {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => {
    probes = [];
    onStatus(true);
    send({ t: 'hello', uid: uid(), name: playerName() });
  };
  ws.onmessage = (e) => {
    const m: ServerMsg = JSON.parse(e.data);
    onMessage(m);
    if (m.t !== 'pong') return;
    const probe = probes.find((p) => p.at === m.at);
    if (probe) probe.rtt = performance.now() - m.at;
  };
  ws.onclose = () => {
    onStatus(false);
    setTimeout(() => connect(onMessage, onStatus), 1500);
  };
}

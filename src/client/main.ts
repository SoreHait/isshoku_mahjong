import '@fontsource/ma-shan-zheng/index.css';
import '@fontsource/smiley-sans/index.css';
import '@fontsource/barlow-condensed/600.css';
import './style.css';
import type { Suit } from '../shared/tiles.ts';
import { frameMs } from '../shared/timing.ts';
import type { Clock, Frame, RoomView, ServerMsg } from '../shared/types.ts';
import { Hud } from './hud.ts';
import { showLobby, showOnline, showRoom } from './lobby.ts';
import { connect, send, watchQuality } from './net.ts';
import { TableScene } from './scene.ts';

const gameEl = document.getElementById('game')!;
const lobbyEl = document.getElementById('lobby')!;
const toastEl = document.getElementById('toast')!;
const netEl = document.getElementById('net')!;

const stageEl = document.getElementById('stage')!;
const scene = new TableScene(stageEl, document.getElementById('table') as HTMLCanvasElement);
const hud = new Hud(scene, (action) => send({ t: 'act', id: decision.id, action }), leaveTable);

let room: RoomView | null = null;
let queue: Frame[] = [];
let playing = false;               // 正在播放事件队列
let decision: { id: number; clock: Clock | null } = { id: 0, clock: null };
let shownDecision = 0;

function setSuit(suit: Suit): void {
  if (document.documentElement.dataset.suit === suit) return;
  document.documentElement.dataset.suit = suit;
  scene.setSuit(suit);
}

function showTable(on: boolean): void {
  gameEl.hidden = !on;
  lobbyEl.hidden = on;
  (on ? stageEl : document.body).append(netEl, toastEl); // 手机竖握时牌桌会旋转，提示随之旋转
}

/** 终局后返回房间 */
function leaveTable(): void {
  scene.clear();
  showTable(false);
  render();
}

function render(): void {
  if (!gameEl.hidden) return;
  setSuit(room?.options.suit === 'p' ? 'p' : 's');
  if (room) showRoom(room); else showLobby();
}

let toastTimer = 0;
function toast(text: string, sticky = false): void {
  toastEl.textContent = text;
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = window.setTimeout(() => { toastEl.textContent = ''; }, 3500);
}

async function play(): Promise<void> {
  if (playing) return;
  playing = true;
  while (queue.length) {
    const { ev, view } = queue.shift()!;
    if (gameEl.hidden) {
      await Promise.all([document.fonts.load('40px "Smiley Sans"', '东南西一二三局本场+x0123456789'), document.fonts.load('600 40px "Barlow Condensed"')]);
      showTable(true);
    }
    setSuit(view.suit);
    if (ev.t !== 'sync') shownDecision = 0;
    if (ev.t !== 'sync' || decision.id !== shownDecision || !decision.id) {
      scene.update(view, ev);
      hud.show(view, ev);
    }
    // 后台标签页或积压过多时跳过动画，直接追上进度
    const ms = document.hidden || queue.length > 30 ? 0 : frameMs(ev);
    if (ms) await new Promise((r) => setTimeout(r, ms));
    if (!queue.length && decision.id !== shownDecision) {
      shownDecision = decision.id;
      hud.setOptions(view.options, decision.clock);
    }
  }
  playing = false;
}

function onMessage(m: ServerMsg): void {
  switch (m.t) {
    case 'lobby': room = null; render(); break;
    case 'room':
      room = m.room;
      render();
      break;
    case 'error': toast(m.message); break;
    case 'pong': showOnline(m.online); break;
    case 'frames':
      hud.setPlayers(m.names, m.online, m.scores);
      decision = { id: m.decision, clock: m.clock };
      queue.push(...m.frames);
      void play();
      break;
  }
}

connect(onMessage, (online) => {
  if (online) toast('');
  else { shownDecision = 0; toast('连接断开，正在重连', true); }
});

watchQuality((q) => {
  netEl.textContent = q ? `ping ${q.ping} ms · loss ${q.loss}%` : '';
  netEl.className = !q ? '' : q.ping >= 300 || q.loss >= 10 ? 'bad' : q.ping >= 150 || q.loss > 0 ? 'fair' : '';
});

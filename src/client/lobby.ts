// 大厅与房间等待页
import { firstTile, suitKind, type Suit } from '../shared/tiles.ts';
import { TIME_LIMITS, type RoomOptions, type RoomView } from '../shared/types.ts';
import { h, signed, tileImg } from './dom.ts';
import { playerName, rename, send } from './net.ts';


/** 一到九排成一列，显示房间所选的花色；交替时两种花色相间 */
function hero(suit: RoomOptions['suit']): HTMLElement {
  const tiles = Array.from({ length: 9 }, (_, i) => {
    const el = tileImg(firstTile(suitKind(i + 1)) + (i === 4 ? 0 : 7), suit === 'alt' ? (i % 2 ? 'p' : 's') : suit);
    el.style.setProperty('--i', String(i));
    return el;
  });
  return h('header', { class: 'hero' }, h('h1', {}, '一色三麻'), h('div', { class: 'fan', 'aria-hidden': 'true' }, ...tiles));
}

const body = h('div', { class: 'body' });
const online = h('p', { class: 'online' });
let heroSuit: RoomOptions['suit'] = 'alt';
let heroEl = hero(heroSuit);
// AGPL：须向网站使用者提供源码，修改后架站请换成自己的仓库地址
const source = h('a', { href: 'https://github.com/SoreHait/isshoku_mahjong', target: '_blank', rel: 'noopener' }, '源代码');
document.getElementById('lobby')!.append(heroEl, body, h('footer', {}, source, ' · AGPL-3.0'));

function setHero(suit: RoomOptions['suit']): void {
  if (suit === heroSuit) return;
  heroSuit = suit;
  const next = hero(suit);
  heroEl.replaceWith(next);
  heroEl = next;
}

export function showOnline(n: number): void {
  online.textContent = `在线 ${n} 人`;
}

export function showLobby(): void {
  setHero('alt');
  const code = h('input', {
    id: 'code', inputmode: 'numeric', maxlength: 5, autocomplete: 'off', placeholder: '5 位数字', required: true, pattern: '[0-9]{5}',
  });
  const name = h('input', { id: 'name', maxlength: 12, value: playerName(), autocomplete: 'off', onchange: () => {
    const v = name.value.trim();
    if (v) rename(v); else name.value = playerName();
  } });
  body.replaceChildren(
    h('section', { class: 'card entry' },
      h('div', { class: 'field' }, h('label', { for: 'name' }, '你的名字'), name),
      h('button', { class: 'primary', onclick: () => send({ t: 'create' }) }, '创建房间'),
      h('form', { class: 'field join', onsubmit: (e: Event) => { e.preventDefault(); send({ t: 'join', code: code.value }); } },
        h('label', { for: 'code' }, '房间码'), h('div', { class: 'row' }, code, h('button', { type: 'submit' }, '加入房间'))),
    ),
    online,
  );
}

function optionRow<T>(label: string, note: string, value: T, choices: [T, string][], enabled: boolean, set: (v: T) => void): HTMLElement {
  return h('div', { class: 'option' },
    h('div', {}, h('b', {}, label), h('small', {}, note)),
    h('div', { class: 'seg', role: 'group', 'aria-label': label }, ...choices.map(([v, text]) =>
      h('button', { type: 'button', 'aria-pressed': String(v === value), disabled: !enabled && v !== value, onclick: () => enabled && set(v) }, text))));
}

export function showRoom(room: RoomView): void {
  const o = room.options;
  const host = room.players.some((p) => p.me && p.host);
  const set = (patch: Partial<RoomOptions>) => send({ t: 'options', options: { ...o, ...patch } });
  const onOff: [boolean, string][] = [[true, '开'], [false, '关']];
  const waiting = 3 - room.players.length;
  setHero(o.suit);
  body.replaceChildren(
    h('section', { class: 'card room' },
      h('div', { class: 'code' }, h('span', {}, '房间码'), h('strong', {}, room.code),
        h('button', { onclick: () => navigator.clipboard?.writeText(room.code) }, '复制')),
      h('ul', { class: 'seats' }, ...[0, 1, 2].map((i) => {
        const p = room.players[i];
        if (!p) return h('li', { class: 'empty' }, '等待加入');
        return h('li', { class: p.online ? '' : 'offline' }, p.name,
          h('small', {}, [p.host && '房主', p.me && '你', !p.online && '离线'].filter(Boolean).join(' · ')),
          h('b', { class: p.score > 0 ? 'up' : p.score < 0 ? 'down' : '' }, signed(p.score)));
      })),
      h('div', { class: 'option' },
        h('div', {}, h('b', {}, '记分板'), h('small', {}, '累计每场终局的合计；退出后回来继续累计，换人则全部清零')),
        host && h('button', { disabled: room.players.every((p) => !p.score), onclick: () => send({ t: 'resetScores' }) }, '重置记分板')),
      h('div', { class: 'options' },
        optionRow<Suit | 'alt'>('花色', '交替：首局随机，之后每局轮换', o.suit, [['s', '纯索子'], ['p', '纯筒子'], ['alt', '交替']], host, (suit) => set({ suit })),
        optionRow('chip', '一发、里宝、赤、花、役满；每枚计 4 点', o.chip, onOff, host, (chip) => set({ chip })),
        optionRow('击飞役满', '指定役满直接击飞对手并结束整场', o.bustYakuman, onOff, host, (bustYakuman) => set({ bustYakuman })),
        optionRow('割目', '骰子 7 点以上时多翻宝牌，割目家输赢双倍', o.wareme, onOff, host, (wareme) => set({ wareme })),
        optionRow('限时', '每步秒数 + 每局备用秒数', o.time, TIME_LIMITS.map(([a, b], i) => [i, `${a}+${b}`]), host, (time) => set({ time })),
      ),
      h('div', { class: 'row end' },
        h('button', { onclick: () => send({ t: 'leave' }) }, '离开房间'),
        host && h('button', { class: 'primary', disabled: waiting > 0, onclick: () => send({ t: 'start' }) }, waiting > 0 ? `还差 ${waiting} 人` : '开始对局'),
        !host && h('span', { class: 'hint' }, waiting > 0 ? `还差 ${waiting} 人` : '等待房主开始'),
      ),
    ),
  );
}

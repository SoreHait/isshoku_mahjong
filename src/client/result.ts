// 单局结算与终局画面
import { firstTile } from '../shared/tiles.ts';
import type { GameView, HandResult, WinView } from '../shared/types.ts';
import { h, num, signed, tileBack, tileImg } from './dom.ts';

const WINDS = '东南西';

function winPanel(w: WinView, r: HandResult, v: GameView, names: string[]): HTMLElement {
  const suit = v.suit;
  const res = w.result;
  const indicators = (tiles: number[], label: string) =>
    h('div', { class: 'inds' }, h('span', {}, label), ...Array.from({ length: 5 }, (_, i) => (tiles[i] === undefined ? tileBack() : tileImg(tiles[i], suit))));
  const how = w.loser === null ? '自摸' : '荣和';
  const value = res.yakuman ? `${res.yakuman} 倍役满` : `${res.fu} 符 ${res.han} 番`;
  return h('article', { class: 'win' },
    h('header', {}, h('b', { class: 'how' }, how), h('strong', {}, names[w.seat]),
      w.loser !== null && h('span', {}, `${names[w.loser]} 放铳`),
      w.pao !== null && h('span', {}, `${names[w.pao]} 包牌`)),
    h('div', { class: 'tiles' },
      h('div', { class: 'group' }, ...w.closed.map((t) => tileImg(t, suit))),
      ...w.melds.map((m) => h('div', { class: 'group' }, ...m.tiles.map((t, i) => (!m.open && (i === 0 || i === 3) ? tileBack() : tileImg(t, suit))))),
      h('div', { class: 'group last' }, tileImg(w.winTile, suit),
        w.asKind !== null && h('span', { class: 'as' }, '当作', tileImg(firstTile(w.asKind) + 3, suit)))),
    h('div', { class: 'indrow' }, indicators(r.doraInd, '宝牌指示'), w.riichi && indicators(r.uraInd, '里宝指示')),
    h('ol', { class: 'yaku' }, ...res.yaku.map((y, i) =>
      h('li', { style: `--i:${i}` }, h('span', {}, y.name), h('b', {}, y.yakuman ? `${y.yakuman} 倍` : `${y.han} 番`)))),
    h('footer', {}, h('span', {}, value), h('strong', { class: 'pts' }, num(w.points)),
      w.title && h('em', {}, w.title), res.chips > 0 && h('span', {}, `chip ${res.chips} 枚${w.loser === null ? '（各家）' : ''}`)));
}

function headline(r: HandResult, names: string[]): string {
  if (r.type === 'kyuushu') return '九种九牌';
  if (r.type === 'nagashi') return `流局役满：${r.nagashi.map((s) => names[s]).join('、')}`;
  return '流局';
}

export function handResult(v: GameView, names: string[], onNext: () => void): HTMLElement {
  const r = v.result!;
  const body = r.type === 'win'
    ? r.wins.map((w) => winPanel(w, r, v, names))
    : [h('article', { class: 'win' }, h('h2', {}, headline(r, names)),
      ...Object.entries(r.hands).map(([s, tiles]) => h('div', { class: 'tenpai' },
        h('strong', {}, names[+s], h('small', {}, r.type === 'kyuushu' ? '宣告' : '听牌')),
        h('div', { class: 'tiles' }, h('div', { class: 'group' }, ...tiles.map((t) => tileImg(t, v.suit)))))))];
  const next = h('button', { class: 'primary', onclick: () => { next.disabled = true; next.textContent = '等待其他人'; onNext(); } }, '继续');
  return h('div', { class: 'overlay' }, h('div', { class: 'sheet' },
    ...body,
    h('ul', { class: 'deltas' }, ...v.players.map((_, i) => (v.me + i) % 3).map((s) => {
      const bust = r.busts.find((b) => b.seat === s);
      return h('li', {},
        h('span', {}, `${WINDS[(s - v.dealer + 3) % 3]} ${names[s]}`, bust && h('i', { class: 'bust' }, '击飞')),
        h('b', {}, num(r.points[s])),
        h('b', { class: r.deltas[s] > 0 ? 'up' : r.deltas[s] < 0 ? 'down' : '' }, signed(r.deltas[s])),
        r.chipDeltas.some(Boolean) && h('small', {}, `chip ${signed(r.chipDeltas[s])}`));
    })),
    h('div', { class: 'row end' }, next)));
}

export function finalResult(v: GameView, names: string[], scores: number[], onClose: () => void): HTMLElement {
  const f = v.final!;
  const chip = f.some((r) => r.chips), bust = f.some((r) => r.bust);
  return h('div', { class: 'overlay' }, h('div', { class: 'sheet final' },
    h('h2', {}, '终局'),
    h('table', {},
      h('thead', {}, h('tr', {}, ...['顺位', '', '点数', '得点', '顺位点', bust && '击飞赏', chip && 'chip', '合计', '累计']
        .filter((x) => x !== false).map((x) => h('th', {}, x as string)))),
      h('tbody', {}, ...f.map((r) => h('tr', { class: r.rank === 1 ? 'first' : '' },
        h('td', {}, String(r.rank)), h('td', {}, names[r.seat]),
        h('td', {}, num(r.points)), h('td', {}, signed(r.base, 1)), h('td', {}, signed(r.uma)),
        bust && h('td', {}, signed(r.bust)), chip && h('td', {}, `${signed(r.chip)}（${num(r.chips)} 枚）`),
        h('td', { class: 'total' }, signed(r.total, 1)), h('td', { class: 'sum' }, signed(scores[r.seat])))))),
    h('div', { class: 'row end' }, h('button', { class: 'primary', onclick: onClose }, '返回房间'))));
}


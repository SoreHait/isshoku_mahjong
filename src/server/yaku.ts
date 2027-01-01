// 役种、符数、番数判定
import {
  M1, M9, S1, S9, EAST, NORTH, WEST, HAKU, CHUN, FLOWER, KINDS,
  countKinds, doraOf, isHonor, isRed, isSuit, isTerminal, isYaochu, kindName, kindOf, suitKind, type Suit,
} from '../shared/tiles.ts';
import type { Meld, WinResult, Yaku } from '../shared/types.ts';
import { decompose, isChiitoi, isKokushi, isKokushi13, GREEN, type Shape } from './shape.ts';
import { ronPoints } from './points.ts';

export interface WinCtx {
  suit: Suit;
  closed: number[];      // 门内牌，不含和牌张
  melds: Meld[];
  winKind: number;       // 和牌牌种（白当高目时为被代替的牌种）
  winTile: number;       // 实际的牌
  tsumo: boolean;
  seatWind: number;
  roundWind: number;
  riichi: 0 | 1 | 2;     // 2 = 两立直
  ippatsu: boolean;
  rinshan: boolean;
  chankan: boolean;
  lastTile: boolean;     // 海底/河底
  first: null | 'tenhou' | 'tenka' | 'chiihou' | 'chiika' | 'renhou';
  doraInd: number[];     // 牌种
  uraInd: number[];
  flowers: number;
}

interface Item extends Yaku { bust?: boolean; pao?: 'sangen' | 'sushi' }
const han = (name: string, n: number): Item => ({ name, han: n, yakuman: 0 });
const yakuman = (name: string, n: number, bust = false, pao?: 'sangen' | 'sushi'): Item => ({ name, han: 0, yakuman: n, bust, pao });

/** 和牌张在牌形中的位置 */
type Place = { type: 'pair' } | { type: 'group'; index: number };
type Form = { type: 'star' | 'chiitoi' | 'kokushi' } | { type: 'normal'; shape: Shape; place: Place };

const isDragon = (k: number) => k >= HAKU && k <= CHUN;
const isWind = (k: number) => k >= EAST && k <= NORTH;

const KYUUREN = [3, 1, 1, 1, 1, 1, 1, 1, 3];
const DAISHARIN = [0, 2, 2, 2, 2, 2, 2, 2, 0];
const SOURYUU = [2, 2, 2, 0, 2, 0, 2, 2, 2];

function starYaku(c: WinCtx, all: number[]): boolean {
  if (!isSuit(c.winKind) || all[c.winKind] !== 8) return false;
  const fromOthers = c.melds.filter((m) => m.kind === c.winKind && m.from !== null).length + (c.tsumo ? 0 : 1);
  return fromOthers <= 1; // 至少 7 张来自自己
}

function yakumanItems(c: WinCtx, form: Form, hand: number[], all: number[]): Item[] {
  const items: Item[] = [];
  const closedOnly = c.melds.length === 0;
  const suits = all.slice(S1, S9 + 1);
  const same = (p: number[], q: number[]) => p.every((n, i) => n === q[i]);

  if (form.type !== 'star') {
    const present = all.map((n, k) => (n ? k : -1)).filter((k) => k >= 0);
    if (form.type === 'kokushi') {
      const before = [...hand];
      before[c.winKind]--;
      items.push(isKokushi13(before) ? yakuman('国士无双十三面', 2, true) : yakuman('国士无双', 1, true));
    }
    if (present.every(isHonor)) items.push(yakuman('字一色', 1, true));
    if (present.every((k) => k === M1 || k === M9 || isHonor(k)) && (all[M1] || all[M9])) {
      items.push(yakuman('万子混一色', 1, true));
    }
    if (present.every(isTerminal)) items.push(yakuman('清老头', 2, true));
    if (c.suit === 's' && present.every((k) => GREEN.has(k))) items.push(yakuman('绿一色', 2));
    if (form.type === 'chiitoi' && present.every(isSuit)) {
      if (c.suit === 'p' && same(suits, DAISHARIN)) items.push(yakuman('大车轮', 2));
      else if (c.suit === 'p' && same(suits, SOURYUU)) items.push(yakuman('一色双龙会', 2));
      else items.push(yakuman('清七对', 1));
    }
    if (closedOnly && present.every(isSuit) && KYUUREN.every((n, i) => suits[i] >= n)) {
      const before = [...suits];
      before[c.winKind - S1]--;
      items.push(same(before, KYUUREN) ? yakuman('纯正九莲宝灯', 2) : yakuman('九莲宝灯', 1));
    }
  }

  if (form.type === 'normal') {
    const { shape, place } = form;
    const tris = shape.groups.filter((g) => g.type === 'tri').map((g) => g.kind).concat(c.melds.map((m) => m.kind));
    if (concealedTriplets(c, shape, place) === 4) {
      items.push(place.type === 'pair' ? yakuman('四暗刻单骑', 2) : yakuman('四暗刻', 1));
    }
    if (tris.filter(isDragon).length === 3) items.push(yakuman('大三元', 1, true, 'sangen'));
    const winds = tris.filter(isWind).length;
    if (winds === 4) items.push(yakuman('大四喜', 2, true, 'sushi'));
    else if (winds === 3 && isWind(shape.pair)) items.push(yakuman('小四喜', 1, true, 'sushi'));
    const kans = c.melds.filter((m) => m.type === 'kan');
    const kanCount = kans.reduce((n, m) => n + m.tiles.length - 3, 0);
    if (kanCount === 4) {
      items.push(kans.length === 4 || kans.length === 1 ? yakuman('清四杠', 2) : yakuman('混四杠', 1));
    }
  }

  // 八星阵不与清四杠重复计算
  if (starYaku(c, all) && !items.some((i) => i.name === '清四杠')) items.push(yakuman('八星阵', 2));

  if (c.first === 'tenhou') items.push(yakuman('天和', 1));
  if (c.first === 'tenka') items.push(yakuman('天花和', 2));
  if (c.first === 'chiihou') items.push(yakuman('地和', 1));
  if (c.first === 'chiika') items.push(yakuman('地花和', 2));
  return items;
}

function concealedTriplets(c: WinCtx, shape: Shape, place: Place): number {
  let n = c.melds.filter((m) => !m.open).length;
  shape.groups.forEach((g, i) => {
    if (g.type === 'tri' && !(!c.tsumo && place.type === 'group' && place.index === i)) n++;
  });
  return n;
}

const yakuhaiCount = (c: WinCtx, k: number) =>
  (isDragon(k) ? 1 : 0) + (k === WEST ? 1 : 0) + (k === c.seatWind ? 1 : 0) + (k === c.roundWind ? 1 : 0);

function normalYaku(c: WinCtx, form: Form, all: number[]): { items: Item[]; fu: number } {
  const items: Item[] = [];
  const menzen = c.melds.every((m) => !m.open);
  const present = all.map((n, k) => (n ? k : -1)).filter((k) => k >= 0);

  if (c.riichi) items.push(c.riichi === 2 ? han('两立直', 2) : han('立直', 1));
  if (c.ippatsu) items.push(han('一发', 1));
  if (menzen && c.tsumo) items.push(han('门前清自摸和', 1));
  if (c.first === 'renhou') items.push(han('人和', 8));
  if (c.chankan) items.push(han('抢杠', 1));
  if (c.rinshan) items.push(han('岭上开花', 1));
  if (c.lastTile) items.push(c.tsumo ? han('海底摸月', 1) : han('河底捞鱼', 1));

  if (present.every((k) => !isYaochu(k))) items.push(han('断幺九', 1));
  if (present.every(isYaochu)) items.push(han('混老头', 2));
  if (present.every((k) => isSuit(k) || isHonor(k))) {
    if (present.every(isSuit)) items.push(han('清一色', menzen ? 6 : 5));
    else if (present.some(isSuit)) items.push(han('混一色', menzen ? 3 : 2));
  }

  if (form.type !== 'normal') {
    items.push(han('七对子', 2));
    return { items, fu: 25 };
  }

  const { shape, place } = form;
  const runs = shape.groups.filter((g) => g.type === 'run').map((g) => g.kind);
  const tris = shape.groups.filter((g) => g.type === 'tri').map((g) => g.kind).concat(c.melds.map((m) => m.kind));

  // 听牌形状的符
  let waitFu = 0;
  let ryanmen = false;
  if (place.type === 'pair') waitFu = 2;
  else {
    const g = shape.groups[place.index];
    if (g.type === 'run') {
      const d = c.winKind - g.kind;
      if (d === 1 || (d === 0 && g.kind === suitKind(7)) || (d === 2 && g.kind === S1)) waitFu = 2;
      else ryanmen = true;
    }
  }
  const pairFu = 2 * yakuhaiCount(c, shape.pair);
  // 不记自摸平和
  if (menzen && !c.tsumo && runs.length === 4 && pairFu === 0 && ryanmen) items.push(han('平和', 1));

  if (menzen) {
    const seen = new Map<number, number>();
    for (const k of runs) seen.set(k, (seen.get(k) ?? 0) + 1);
    const pairs = [...seen.values()].reduce((n, v) => n + Math.floor(v / 2), 0);
    if (pairs === 2) items.push(han('二杯口', 3));
    else if (pairs === 1) items.push(han('一杯口', 1));
  }

  for (const k of tris) {
    const name = kindName(k, c.suit);
    if (isDragon(k)) items.push(han(`役牌 ${name}`, 1));
    if (k === WEST) items.push(han('常役 西', 1));
    if (k === c.roundWind) items.push(han(`场风 ${name}`, 1));
    if (k === c.seatWind) items.push(han(`自风 ${name}`, 1));
  }
  if (tris.filter(isDragon).length === 2 && isDragon(shape.pair)) items.push(han('小三元', 2));

  if ([1, 4, 7].every((n) => runs.includes(suitKind(n)))) items.push(han('一气通贯', menzen ? 2 : 1));

  const groupYaochu = [
    ...runs.map((k) => k === S1 || k === suitKind(7)), ...tris.map(isYaochu), isYaochu(shape.pair),
  ].every(Boolean);
  if (groupYaochu && runs.length) {
    if (present.some(isHonor)) items.push(han('混全带幺九', menzen ? 2 : 1));
    else items.push(han('纯全带幺九', menzen ? 3 : 2));
  }

  if (tris.length === 4) items.push(han('对对和', 2));
  if (concealedTriplets(c, shape, place) === 3) items.push(han('三暗刻', 2));
  if (c.melds.filter((m) => m.type === 'kan').length === 3) items.push(han('三杠子', 2));

  let fu = 20 + waitFu + pairFu;
  if (c.tsumo) fu += 2;
  else if (menzen) fu += 10;
  shape.groups.forEach((g, i) => {
    if (g.type !== 'tri') return;
    const open = !c.tsumo && place.type === 'group' && place.index === i;
    fu += (open ? 2 : 4) * (isYaochu(g.kind) ? 2 : 1);
  });
  for (const m of c.melds) {
    fu += (m.open ? 2 : 4) * (isYaochu(m.kind) ? 2 : 1) * (m.type === 'kan' ? 4 : 1);
  }
  fu = Math.max(30, Math.ceil(fu / 10) * 10);
  return { items, fu };
}

function evaluateForm(c: WinCtx, form: Form, hand: number[], all: number[]): WinResult | null {
  // 宝牌：winTile 被当作高目时按代替后的牌种计，且不算赤牌
  const substituted = kindOf(c.winTile) !== c.winKind;
  const tiles = [...c.closed, ...c.melds.flatMap((m) => m.tiles)];
  if (!substituted) tiles.push(c.winTile);
  const red = tiles.filter(isRed).length;
  const flower = c.flowers === 4 ? 5 : c.flowers;
  const countDora = (inds: number[]) => inds.reduce((n, i) => {
    const d = doraOf(i);
    return n + (d === FLOWER ? c.flowers : all[d]);
  }, 0);
  const dora = countDora(c.doraInd);
  const ura = c.riichi ? countDora(c.uraInd) : 0;
  const plainChips = (c.ippatsu ? 1 : 0) + ura + red + flower;

  const ym = yakumanItems(c, form, hand, all);
  if (ym.length) {
    const mult = ym.reduce((n, i) => n + i.yakuman, 0);
    const pao = (key: string) => ym.filter((i) => i.pao === key).reduce((n, i) => n + i.yakuman, 0);
    return {
      yaku: ym.map(({ name, han, yakuman }) => ({ name, han, yakuman })),
      han: 0, fu: 0, yakuman: mult, oneHan: false,
      bust: ym.some((i) => i.bust),
      paoMult: { sangen: pao('sangen'), sushi: pao('sushi') },
      chips: mult * (c.tsumo ? 5 : 10) + plainChips, // 役满 chip 按总收入计，自摸时两家各付一半
    };
  }

  const { items, fu } = normalYaku(c, form, all);
  if (!items.length) return null;
  if (dora) items.push(han('宝牌', dora));
  if (red) items.push(han('赤宝牌', red));
  if (flower) items.push(han('花牌', flower));
  if (ura) items.push(han('里宝牌', ura));
  const total = items.reduce((n, i) => n + i.han, 0);
  return {
    yaku: items, han: total, fu, yakuman: 0,
    oneHan: total === 1 && c.melds.every((m) => !m.open),
    bust: false, paoMult: { sangen: 0, sushi: 0 },
    chips: plainChips + (c.first === 'renhou' ? 5 : 0),
  };
}

/** 役满牌型优先（即使累计役满点数更高），其次比点数、番、符。一番役满不参与高点法比较。 */
export function better(a: WinResult | null, b: WinResult | null): WinResult | null {
  if (!a || !b) return a ?? b;
  const key = (r: WinResult) => [r.yakuman, r.yakuman ? 0 : ronPoints({ ...r, oneHan: false }, false), r.han, r.fu, r.chips];
  const ka = key(a), kb = key(b);
  for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] > kb[i] ? a : b;
  return a;
}

/** 返回最高目的和牌结果；无役或不成和牌时返回 null */
export function evaluate(c: WinCtx): WinResult | null {
  const hand = countKinds(c.closed);
  hand[c.winKind]++;
  const all = [...hand];
  for (const m of c.melds) all[m.kind] += m.tiles.length;
  if (all.length !== KINDS + 1) throw new Error('bad counts');

  const forms: Form[] = [];
  if (starYaku(c, all)) forms.push({ type: 'star' });
  if (c.melds.length === 0 && isChiitoi(hand)) forms.push({ type: 'chiitoi' });
  if (c.melds.length === 0 && isKokushi(hand)) forms.push({ type: 'kokushi' });
  for (const shape of decompose(hand)) {
    if (shape.pair === c.winKind) forms.push({ type: 'normal', shape, place: { type: 'pair' } });
    const seen = new Set<string>();
    shape.groups.forEach((g, index) => {
      const has = g.type === 'tri' ? g.kind === c.winKind : c.winKind >= g.kind && c.winKind <= g.kind + 2;
      if (!has || seen.has(g.type + g.kind)) return;
      seen.add(g.type + g.kind);
      forms.push({ type: 'normal', shape, place: { type: 'group', index } });
    });
  }
  let best: WinResult | null = null;
  for (const form of forms) best = better(best, evaluateForm(c, form, hand, all));
  return best;
}

// 牌形分析：拆面子、听牌
import { KINDS, M1, M9, S1, S9, EAST, CHUN, HATSU, FLOWER, copies, countKinds, isSuit } from '../shared/tiles.ts';
import type { Meld } from '../shared/types.ts';

export interface Group { type: 'run' | 'tri'; kind: number }
export interface Shape { pair: number; groups: Group[] }

function splitGroups(c: number[], k: number, acc: Group[], out: Group[][]): void {
  while (k < KINDS && c[k] === 0) k++;
  if (k >= KINDS) { out.push([...acc]); return; }
  const n = c[k];
  // 同一牌种取 t 组刻子，剩下的全部做顺子的首张
  for (let t = 0; t * 3 <= n; t++) {
    const runs = n - t * 3;
    if (runs > 0 && !(isSuit(k) && k + 2 <= S9 && c[k + 1] >= runs && c[k + 2] >= runs)) continue;
    c[k] = 0;
    if (runs) { c[k + 1] -= runs; c[k + 2] -= runs; }
    for (let i = 0; i < t; i++) acc.push({ type: 'tri', kind: k });
    for (let i = 0; i < runs; i++) acc.push({ type: 'run', kind: k });
    splitGroups(c, k + 1, acc, out);
    acc.length -= t + runs;
    if (runs) { c[k + 1] += runs; c[k + 2] += runs; }
    c[k] = n;
  }
}

/** 所有「N面子+1雀头」的拆法（counts 只含门内牌） */
export function decompose(counts: readonly number[]): Shape[] {
  const c = counts.slice(0, KINDS);
  const shapes: Shape[] = [];
  for (let k = 0; k < KINDS; k++) {
    if (c[k] < 2) continue;
    c[k] -= 2;
    const out: Group[][] = [];
    splitGroups(c, 0, [], out);
    for (const groups of out) shapes.push({ pair: k, groups });
    c[k] += 2;
  }
  return shapes;
}

const total = (c: readonly number[]) => c.reduce((a, b) => a + b, 0);

/** 七对子：能一对一对拆开即可（4+4+6 也算） */
export const isChiitoi = (c: readonly number[]) => total(c) === 14 && c.every((n) => n % 2 === 0);

/** 国士所需的 13 张：花色 1、9 各两张（19s19p 互相代替），其余幺九各一张 */
const KOKUSHI = new Array<number>(KINDS + 1).fill(0);
KOKUSHI[M1] = KOKUSHI[M9] = 1;
KOKUSHI[S1] = KOKUSHI[S9] = 2;
for (let k = EAST; k <= CHUN; k++) KOKUSHI[k] = 1;
export const isKokushi = (c: readonly number[]) =>
  total(c) === 14 && c.every((n, k) => (KOKUSHI[k] ? n >= KOKUSHI[k] : n === 0));
export const isKokushi13 = (c: readonly number[]) => c.every((n, k) => n === KOKUSHI[k]);

export const isNormalWin = (c: readonly number[]) => isChiitoi(c) || isKokushi(c) || decompose(c).length > 0;

export function ownCounts(closed: readonly number[], melds: readonly Meld[]): number[] {
  return countKinds([...closed, ...melds.flatMap((m) => m.tiles)]);
}

/** 一般听牌形状的听牌。自己已用尽的牌不算听；花尚未拔出时牌数不足，不成听牌。 */
export function waits(closed: readonly number[], melds: readonly Meld[]): number[] {
  const c = countKinds(closed);
  if (c[FLOWER]) return [];
  const own = ownCounts(closed, melds);
  const result: number[] = [];
  for (let k = 0; k < KINDS; k++) {
    if (own[k] >= copies(k)) continue;
    c[k]++;
    if (isNormalWin(c)) result.push(k);
    c[k]--;
  }
  return result;
}

/** 八星阵：已持有 7 张相同牌时，第 8 张可直接和牌。须 7 张来自自己，故鸣过两次的不成立；鸣过一次的只能自摸，由役种判定检查 */
export function starWaits(closed: readonly number[], melds: readonly Meld[]): number[] {
  const own = ownCounts(closed, melds);
  const result: number[] = [];
  for (let k = S1; k <= S9; k++) {
    if (own[k] === 7 && melds.filter((m) => m.kind === k && m.from !== null).length <= 1) result.push(k);
  }
  return result;
}

export const GREEN = new Set([S1 + 1, S1 + 2, S1 + 3, S1 + 5, S1 + 7, HATSU]);

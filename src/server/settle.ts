// 结算：和牌点数 → 确定顺位 → 击飞规则。0 点可以续行，负点才击飞
import type { Bust, FinalRow, WinResult } from '../shared/types.ts';
import { ronPoints, tsumoPoints } from './points.ts';

export const START_POINTS = 70000;
const UMA = [40, -10, -30];
const BUST_PRIZE = 20;
const CHIP_VALUE = 4;
const SEATS = [0, 1, 2];

export interface Table {
  points: number[];
  dealer: number;
  honba: number;
  sticks: number;
  wareme: number | null;
  chip: boolean;
  bustYakuman: boolean;
}

export interface Winner { seat: number; loser: number | null; pao: number | null; paoMult: number; result: WinResult }

export interface Settlement {
  deltas: number[];
  chipDeltas: number[];
  handPoints: number[]; // 每个和牌者的牌型得点
  busts: Bust[];
  first: number | null; // 击飞役满：强制第一
  last: number | null;  // 击飞役满的包牌者：强制第三
}

class Ledger {
  points = [0, 0, 0];
  chips = [0, 0, 0];
  move(from: number, to: number, n: number) { this.points[from] -= n; this.points[to] += n; }
  chip(from: number, to: number, n: number) { this.chips[from] -= n; this.chips[to] += n; }
}

/** 触发击飞规则：victims 有剩余点数时全部归击飞者 */
function applyBust(t: Table, l: Ledger, victims: number[], by: number): void {
  for (const v of victims) {
    const left = t.points[v] + l.points[v];
    if (left > 0) l.move(v, by, left);
  }
}

/** winners 按头跳顺序排列 */
export function settleWins(t: Table, winners: Winner[]): Settlement {
  const l = new Ledger();
  const busts: Bust[] = [];
  const handPoints: number[] = [];
  let first: number | null = null, last: number | null = null;
  let victims: number[] = [];
  const isBusted = (s: number) => busts.some((b) => b.seat === s);

  winners.forEach((w, i) => {
    const others = SEATS.filter((s) => s !== w.seat);
    const isDealer = w.seat === t.dealer;
    let gained = 0;
    // 割目：输赢点数双倍（本场、供托除外）
    const pay = (from: number, n: number) => {
      const amount = from === t.wareme || w.seat === t.wareme ? n * 2 : n;
      l.move(from, w.seat, amount);
      gained += amount;
    };
    // 复合役满时包牌只包对应的那个役满
    const part = (mult: number) => ({ ...w.result, yakuman: mult });
    const pao = w.pao;
    const paoMult = pao === null ? 0 : w.paoMult;
    const restMult = w.result.yakuman - paoMult;
    const honba = i === 0 ? t.honba * 1000 : 0; // 双响时本场、供托归头跳
    const chips = t.chip ? w.result.chips : 0;

    if (w.loser === null) {
      for (const o of others) {
        if (!w.result.yakuman || restMult) pay(o, tsumoPoints(part(restMult), isDealer, o === t.dealer));
        if (pao !== null) pay(pao, tsumoPoints(part(paoMult), isDealer, o === t.dealer));
        l.move(pao ?? o, w.seat, honba);
        l.chip(pao ?? o, w.seat, chips);
      }
    } else {
      if (!w.result.yakuman || restMult) pay(w.loser, ronPoints(part(restMult), isDealer));
      if (pao !== null) {
        const n = ronPoints(part(paoMult), isDealer);
        pay(w.loser, n / 2);
        pay(pao, n / 2);
      }
      l.move(pao ?? w.loser, w.seat, honba);
      l.chip(pao ?? w.loser, w.seat, chips);
    }
    handPoints.push(gained);
    if (i === 0) l.points[w.seat] += t.sticks * 1000;

    if (t.bustYakuman && w.result.bust && first === null) {
      first = w.seat;
      last = pao;
      victims = w.loser === null || (pao !== null && pao !== w.loser) ? others : [w.loser];
      for (const v of victims) {
        if (!isBusted(v)) busts.push({ seat: v, by: w.seat, payer: pao ?? v });
      }
    }
    for (const o of others) {
      if (t.points[o] + l.points[o] < 0 && !isBusted(o)) busts.push({ seat: o, by: w.seat, payer: pao ?? o });
    }
  });

  if (first !== null) applyBust(t, l, victims.filter((v) => v !== first), first);
  return { deltas: l.points, chipDeltas: l.chips, handPoints, busts, first, last };
}

/** 流局役满：3 倍役满自摸点数，chip 15 枚 all；不计本场，供托留场。seats 按亲家起的顺序 */
export function settleNagashi(t: Table, seats: number[]): Settlement {
  const l = new Ledger();
  const busts: Bust[] = [];
  const value = { han: 0, fu: 0, yakuman: 3, oneHan: false };
  const handPoints: number[] = [];
  for (const s of seats) {
    let gained = 0;
    for (const o of SEATS.filter((x) => x !== s)) {
      const n = tsumoPoints(value, s === t.dealer, o === t.dealer) * (o === t.wareme || s === t.wareme ? 2 : 1);
      l.move(o, s, n);
      gained += n;
      if (t.chip) l.chip(o, s, 15);
    }
    handPoints.push(gained);
  }
  const first = t.bustYakuman ? seats[0] : null;
  for (const o of SEATS) {
    if (o === seats[0]) continue;
    if (first !== null || t.points[o] + l.points[o] < 0) busts.push({ seat: o, by: seats[0], payer: o });
  }
  if (first !== null) applyBust(t, l, SEATS.filter((s) => s !== first), first);
  return { deltas: l.points, chipDeltas: l.chips, handPoints, busts, first, last: null };
}

/** 流局罚符：每个不听者向每个听牌者付 4000 */
export function settleDraw(t: Table, tenpai: number[]): Settlement {
  const l = new Ledger();
  const noten = SEATS.filter((s) => !tenpai.includes(s));
  if (noten.length < 3) for (const n of noten) for (const s of tenpai) l.move(n, s, 4000);
  // 因流局被击飞时没有唯一的击飞者（by = null），击飞赏由收取罚符者平分
  const busts = SEATS.filter((s) => t.points[s] + l.points[s] < 0).map((s) => ({ seat: s, by: null, payer: s }));
  return { deltas: l.points, chipDeltas: l.chips, handPoints: [], busts, first: null, last: null };
}

/** 顺位：同点时起家顺序靠前者优先 */
export function ranking(points: number[], first: number | null = null, last: number | null = null): number[] {
  const order = (s: number) => (s === first ? 0 : s === last ? 2 : 1);
  return [...SEATS].sort((a, b) => order(a) - order(b) || points[b] - points[a] || a - b);
}

export function finalScores(
  points: number[], chips: number[], s: Settlement, sticks: number,
): FinalRow[] {
  const order = ranking(points, s.first, s.last);
  const pts = [...points];
  pts[order[0]] += sticks * 1000; // 剩余供托归第一名
  const prize = [0, 0, 0];
  for (const b of s.busts) {
    const receivers = b.by !== null ? [b.by] : SEATS.filter((x) => s.deltas[x] > 0);
    if (!receivers.length) continue;
    prize[b.payer] -= BUST_PRIZE;
    for (const r of receivers) prize[r] += BUST_PRIZE / receivers.length;
  }
  return order.map((seat, rank) => {
    const base = (pts[seat] - START_POINTS) / 1000;
    const chip = chips[seat] * CHIP_VALUE;
    return {
      seat, rank: rank + 1, points: pts[seat], base, uma: UMA[rank], bust: prize[seat],
      chips: chips[seat], chip, total: base + UMA[rank] + prize[seat] + chip,
    };
  });
}

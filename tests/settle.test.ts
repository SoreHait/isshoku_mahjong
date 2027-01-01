import test from 'node:test';
import assert from 'node:assert/strict';
import { settleDraw, settleNagashi, settleWins, finalScores, type Table } from '../src/server/settle.ts';
import type { WinResult } from '../src/shared/types.ts';

const table = (o: Partial<Table> = {}): Table =>
  ({ points: [70000, 70000, 70000], dealer: 0, honba: 0, sticks: 0, wareme: null, chip: true, bustYakuman: false, ...o });
const mangan: WinResult = { yaku: [], han: 5, fu: 30, yakuman: 0, oneHan: false, bust: false, paoMult: { sangen: 0, sushi: 0 }, chips: 2 };
const ym = (n: number, bust = true, tsumo = false): WinResult => ({ ...mangan, han: 0, fu: 0, yakuman: n, bust, chips: n * (tsumo ? 5 : 10) });
const w = (seat: number, loser: number | null, result: WinResult, pao: number | null = null, paoMult = 0) => ({ seat, loser, result, pao, paoMult });
const totals = (t: Table, s: ReturnType<typeof settleWins>) =>
  finalScores(t.points.map((p, i) => p + s.deltas[i]), s.chipDeltas, s, 0);

test('本场、供托、chip', () => {
  assert.deepEqual(settleWins(table({ honba: 2, sticks: 1 }), [w(1, 2, mangan)]).deltas, [0, 11000, -10000]);
  const s = settleWins(table({ honba: 2, sticks: 1 }), [w(1, null, mangan)]);
  assert.deepEqual(s.deltas, [-7000, 13000, -5000]);
  assert.deepEqual(s.chipDeltas, [-2, 4, -2]);
});

test('双响：分开计算，本场供托归头跳', () => {
  const s = settleWins(table({ honba: 1, sticks: 2 }), [w(1, 0, mangan), w(2, 0, mangan)]);
  assert.deepEqual(s.deltas, [-17000, 11000, 8000]);
});

test('割目双倍，不含本场供托与 chip', () => {
  assert.deepEqual(settleWins(table({ honba: 1, wareme: 2 }), [w(1, 2, mangan)]).deltas, [0, 17000, -17000]);
  assert.deepEqual(settleWins(table({ wareme: 0 }), [w(1, null, mangan)]).deltas, [-10000, 13000, -3000]);
  assert.deepEqual(settleWins(table({ wareme: 0 }), [w(1, null, mangan)]).chipDeltas, [-2, 4, -2]);
});

test('罚符：每个不听者付每个听牌者 4000', () => {
  assert.deepEqual(settleDraw(table(), [0, 1]).deltas, [4000, 4000, -8000]);
  assert.deepEqual(settleDraw(table(), [1]).deltas, [-4000, 8000, -4000]);
  assert.deepEqual(settleDraw(table(), []).deltas, [0, 0, 0]);
  assert.deepEqual(settleDraw(table(), [0, 1, 2]).deltas, [0, 0, 0]);
});

test('包牌：自摸全包、铳和半包、chip 全包、复合只包对应役满', () => {
  assert.deepEqual(settleWins(table(), [w(1, null, ym(1), 2, 1)]).deltas, [0, 30000, -30000]);
  assert.deepEqual(settleWins(table(), [w(1, null, ym(1, true, true), 2, 1)]).chipDeltas, [0, 10, -10]);
  assert.deepEqual(settleWins(table(), [w(1, 0, ym(1), 2, 1)]).deltas, [-16000, 32000, -16000]);
  assert.deepEqual(settleWins(table(), [w(1, 0, ym(1), 2, 1)]).chipDeltas, [0, 10, -10]);
  assert.deepEqual(settleWins(table(), [w(1, 2, ym(1), 2, 1)]).deltas, [0, 32000, -32000]);
  assert.deepEqual(settleWins(table(), [w(1, null, ym(2), 2, 1)]).deltas, [-20000, 60000, -40000]);
  assert.deepEqual(settleWins(table(), [w(1, 0, ym(2), 2, 1)]).deltas, [-48000, 64000, -16000]);
});

test('击飞：负点才飞，0 点续行，击飞赏 20', () => {
  assert.deepEqual(settleWins(table({ points: [8000, 132000, 70000] }), [w(1, 0, mangan)]).busts, []);
  const t = table({ points: [7000, 133000, 70000] });
  const s = settleWins(t, [w(1, 0, mangan)]);
  assert.deepEqual(s.busts, [{ seat: 0, by: 1, payer: 0 }]);
  const f = totals(t, s);
  // 1: 141000 → 71 + 40 + 20 + chip 2×4
  assert.deepEqual(f.map((r) => [r.seat, r.total]), [[1, 139], [2, -10], [0, -71 - 30 - 20 - 8]]);
});

test('击飞役满：铳和单飞，剩余点数归和牌者，强制第一', () => {
  const t = table({ points: [10000, 60000, 140000], bustYakuman: true });
  const s = settleWins(t, [w(0, 1, ym(1))]); // 亲 48000
  assert.deepEqual(s.deltas, [60000, -60000, 0]);
  const f = totals(t, s);
  assert.deepEqual(f.map((r) => r.seat), [0, 2, 1], '点数不是最高也记第一');
  assert.deepEqual(f.map((r) => r.bust), [20, 0, -20]);
});

test('击飞役满：低于 0 点者点数不变', () => {
  const t = table({ points: [100000, 20000, 90000], bustYakuman: true });
  assert.deepEqual(settleWins(t, [w(0, 1, ym(1))]).deltas, [48000, -48000, 0]);
});

test('包牌击飞', () => {
  const t = table({ bustYakuman: true });
  // 自摸双飞，击飞赏由包牌者全付
  const a = settleWins(t, [w(1, null, ym(1), 2, 1)]);
  assert.deepEqual(a.deltas, [-70000, 140000, -70000]);
  const f = totals(t, a);
  assert.deepEqual(f.map((r) => [r.seat, r.bust]), [[1, 40], [0, 0], [2, -40]]);
  // 包牌者铳和单飞
  assert.deepEqual(settleWins(t, [w(1, 2, ym(1), 2, 1)]).busts.map((b) => b.seat), [2]);
  // 非包牌者铳和双飞，包牌者记三位
  const b = settleWins(t, [w(1, 0, ym(1), 2, 1)]);
  assert.deepEqual(b.busts, [{ seat: 0, by: 1, payer: 2 }, { seat: 2, by: 1, payer: 2 }]);
  assert.equal(totals(t, b)[2].seat, 2);
});

test('不含击飞规则的役满不触发击飞', () => {
  const s = settleWins(table({ bustYakuman: true }), [w(1, null, ym(1, false))]);
  assert.deepEqual([s.busts, s.first], [[], null]);
});

test('流局役满', () => {
  const s = settleNagashi(table(), [1]);
  assert.deepEqual(s.deltas, [-60000, 90000, -30000]);
  assert.deepEqual(s.chipDeltas, [-15, 30, -15]);
  const b = settleNagashi(table({ bustYakuman: true }), [1]);
  assert.deepEqual([b.deltas, b.first], [[-70000, 140000, -70000], 1]);
});

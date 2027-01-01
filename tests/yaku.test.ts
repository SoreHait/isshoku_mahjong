import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, type WinCtx } from '../src/server/yaku.ts';
import { waits } from '../src/server/shape.ts';
import { ronPoints, tsumoPoints } from '../src/server/points.ts';
import { Deck, kinds } from './helpers.ts';

type Opt = Partial<Omit<WinCtx, 'melds' | 'closed'>> & { open?: string[]; ankan?: string[] };
function win(closed: string, winTile: string, o: Opt = {}) {
  const d = new Deck();
  const { open = [], ankan = [], ...rest } = o;
  const melds = [...open.map((m) => d.meld(m)), ...ankan.map((m) => d.meld(m, false))];
  const tile = d.tiles(winTile)[0];
  return evaluate({
    suit: 's', closed: d.tiles(closed), melds, winKind: kinds(winTile)[0], winTile: tile, tsumo: false,
    seatWind: 12, roundWind: 11, riichi: 0, ippatsu: false, rinshan: false, chankan: false, lastTile: false,
    first: null, doraInd: [], uraInd: [], flowers: 0, ...rest,
  });
}
const names = (r: ReturnType<typeof win>) => r?.yaku.map((y) => y.name).sort() ?? null;
const has = (r: ReturnType<typeof win>, ...n: string[]) => assert.deepEqual(names(r), n.sort());

test('普通役', () => {
  has(win('234567s 345s 66s 78s', '9s'), '平和', '清一色');
  has(win('19m 19m 11s EE SS WW N', 'N'), '七对子', '混老头');
  has(win('123s 456s 99m EE', 'E', { open: ['111m'] }), '场风 东');
  has(win('123s 456s 99m WW', 'W', { open: ['111m'] }), '常役 西');
  has(win('123s 456s 99m WW', 'W', { open: ['111m'], seatWind: 13 }), '常役 西', '自风 西');
  assert.equal(win('123s 456s 99m NN', 'N', { open: ['111m'] }), null, '北为客风');
  has(win('234s 567s 88s 34s', '5s', { open: ['222s'] }), '断幺九', '清一色');
});

test('不记自摸平和，但仍为 30 符', () => {
  const r = win('234s 567s 345s NN 67s', '8s', { tsumo: true });
  has(r, '混一色', '门前清自摸和');
  assert.equal(r!.fu, 30);
});

test('北作雀头可平和，西不行', () => {
  assert.ok(names(win('234s 567s 345s NN 67s', '8s'))!.includes('平和'));
  assert.ok(!names(win('234s 567s 345s WW 67s', '8s'))!.includes('平和'));
});

test('七对子承认 4+4+6，且为两番', () => {
  has(win('2222s 4444s 77777s', '7s', { suit: 'p' }), '清七对');
  has(win('1111m EEEE 77s 88s C', 'C'), '七对子');
});

test('国士：19s 各两张', () => {
  const ks = '19m 1199s ESWNPFC';
  assert.equal(waits(new Deck().tiles(ks)).length, 11);
  has(win(ks, '1m'), '国士无双十三面');
  has(win('119m 1199s ESWNPF', 'C'), '国士无双');
  assert.equal(win('19m 199s ESWNPFCC', 'C'), null);
});

test('单倍与双倍役满', () => {
  has(win('111m 999m 111s 55s EE', 'E', { tsumo: true }), '四暗刻');
  has(win('111m 999m 111s 555s E', 'E'), '四暗刻单骑');
  has(win('1112345678999s', '5s'), '纯正九莲宝灯');
  has(win('1112345567899s', '9s'), '九莲宝灯');
  has(win('FFF CCC 23s 99m', '1s', { open: ['PPP'] }), '大三元');
  has(win('SSS 23s NN', '1s', { open: ['EEE', 'WWW'] }), '小四喜');
  has(win('SSS NN 55s', 'N', { open: ['EEE', 'WWW'] }), '大四喜');
  has(win('EE SS WW NN PP FF C', 'C'), '字一色');
  has(win('11m PP', 'P', { open: ['999m', 'SSS', 'EEE'] }), '万子混一色');
  has(win('11s 99m', '9m', { open: ['111m', '999s', '111s'] }), '清老头');
  has(win('234s 66s 88s', '8s', { open: ['FFF', '333s'] }), '绿一色');
  assert.ok(!names(win('234s 66s 88s', '8s', { open: ['FFF', '333s'], suit: 'p' }))!.includes('绿一色'), '绿一色限定索子');
});

test('筒子限定：大车轮、一色双龙会，且不复合清七对', () => {
  has(win('2233445566778s', '8s', { suit: 'p' }), '大车轮');
  has(win('1122335577889s', '9s', { suit: 'p' }), '一色双龙会');
  has(win('2233445566778s', '8s'), '清七对');
});

test('绿一色复合清七对为三倍', () => {
  const r = win('2222s 33s 4444s 66s 8s', '8s');
  has(r, '绿一色', '清七对');
  assert.equal(r!.yakuman, 3);
});

test('四杠子', () => {
  has(win('6s', '6s', { open: ['2222s', '3333s', '4444s', 'EEEE'] }), '清四杠');
  has(win('123s 456s 99m 78s', '9s', { open: ['5555555s'] }), '清四杠');
  has(win('123s 78s 99m', '9s', { open: ['55555s', '66666s'] }), '混四杠');
  has(win('78s 99m', '9s', { open: ['55555s', '6666s', '1111s'] }), '混四杠');
  assert.ok(names(win('78s EE', '9s', { open: ['5555s', '6666s', '4444s'], rinshan: true, tsumo: true }))!.includes('三杠子'));
  assert.ok(!names(win('WW 789s 23s', '1s', { open: ['55555s', 'EEEE'] }))!.includes('三杠子'), '重复加杠不计入三杠子');
});

test('八星阵', () => {
  has(win('5555555s 19m ESWN', '5s'), '八星阵');
  has(win('555s 19m ESWNP', '5s', { ankan: ['5555s'] }), '八星阵');
  assert.equal(win('5555s 19m ESWN', '5s', { open: ['555s'] }), null, '荣和时只有 6 张来自自己');
  has(win('5555s 19m ESWN', '5s', { open: ['555s'], tsumo: true }), '八星阵');
  assert.equal(win('555555s 19m ESWNP', '5s'), null, '只有 7 张');
});

test('八星阵不与清四杠重复', () => {
  const r = win('46s 789s EE 999m', '5s', { ankan: ['5555555s'], tsumo: true });
  assert.equal(r!.yaku.length, 1);
  assert.equal(r!.yakuman, 2);
});

test('人和：8 番 5 chip；手牌为役满时只记役满', () => {
  const r = win('123s 456s 99m EE 111s', 'E', { first: 'renhou' })!;
  has(r, '人和', '场风 东');
  assert.equal(r.han, 9);
  assert.equal(r.chips, 5);
  const y = win('1112345678999s', '5s', { first: 'renhou' })!;
  assert.deepEqual([y.yakuman, y.chips], [2, 20]);
});

test('宝牌与 chip', () => {
  const r = win('123s 456s 789s 99m EE', 'E', { riichi: 1, ippatsu: true, flowers: 2, doraInd: kinds('H'), uraInd: kinds('H') })!;
  const y = Object.fromEntries(r.yaku.map((x) => [x.name, x.han]));
  assert.deepEqual([y['宝牌'], y['花牌'], y['里宝牌']], [2, 2, 2]);
  assert.equal(r.chips, 1 + 2 + 2);
  assert.equal(win('123s 456s 789s 99m EE', 'E', { flowers: 4 })!.chips, 5);
  assert.equal(win('111m 999m 111s 666s E', 'E', { flowers: 1 })!.chips, 21, '役满 chip 再加普通 chip');
  assert.equal(win('111m 999m 111s 666s E', 'E', { flowers: 1, tsumo: true })!.chips, 11, '自摸时役满 chip 每家减半，普通 chip 不变');
});

test('一番门清牌记作役满点数、无 chip', () => {
  const one = win('234s 678s 999m NN 11m', 'N', { riichi: 1 })!;
  assert.deepEqual([one.han, one.oneHan, one.chips, ronPoints(one, false)], [1, true, 0, 32000]);
  assert.equal(win('234s 678s 999m NN 11m', 'N', { riichi: 1, flowers: 1 })!.oneHan, false);
  const open = win('234s 678s 11m PP', 'P', { open: ['999m'] })!;
  assert.deepEqual([open.han, open.oneHan, ronPoints(open, false)], [1, false, 1000]);
});

test('点数表', () => {
  const v = (han: number, fu: number) => ({ han, fu, yakuman: 0, oneHan: false });
  // [子荣, 亲荣, 子自摸闲付, 子自摸亲付, 亲自摸每家]
  const row = (han: number, fu: number) => [
    ronPoints(v(han, fu), false), ronPoints(v(han, fu), true),
    tsumoPoints(v(han, fu), false, false), tsumoPoints(v(han, fu), false, true), tsumoPoints(v(han, fu), true, false),
  ];
  assert.deepEqual(row(1, 30), [1000, 2000, 1000, 1000, 1000]);
  assert.deepEqual(row(2, 30), [2000, 3000, 1000, 2000, 2000]);
  assert.deepEqual(row(3, 30), [4000, 6000, 2000, 3000, 3000]);
  assert.deepEqual(row(3, 40), [6000, 8000, 2000, 4000, 4000]);
  assert.deepEqual(row(4, 25), [7000, 10000, 3000, 4000, 5000]);
  for (const [h, f] of [[4, 30], [3, 60], [5, 30]]) assert.deepEqual(row(h, f), [8000, 12000, 3000, 5000, 5000]);
  assert.deepEqual(row(6, 30), [12000, 18000, 4000, 7000, 7000]);
  assert.deepEqual(row(8, 30), [16000, 24000, 5000, 9000, 9000]);
  assert.deepEqual(row(11, 30), [24000, 36000, 7000, 13000, 13000]);
  assert.deepEqual(row(14, 30), [32000, 48000, 10000, 20000, 20000]);
  assert.deepEqual(row(15, 30), [40000, 56000, 13000, 25000, 25000]);
  assert.deepEqual(row(18, 30), [48000, 64000, 16000, 30000, 30000]);
});

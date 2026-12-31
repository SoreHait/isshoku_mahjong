import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, type Deal } from '../src/server/game.ts';
import { kindOf, TILE_COUNT } from '../src/shared/tiles.ts';
import type { RoomOptions } from '../src/shared/types.ts';
import { OPTS, kinds, rig } from './helpers.ts';

const JUNK1 = '19m 1357s ESWNPFC'; // 散牌
const JUNK2 = '19m 1368s WWNPFCC'; // 不含东、南的散牌
function game(deal: () => Deal, opts: Partial<RoomOptions> = {}) {
  const events: string[] = [];
  const g = new Game({ ...OPTS, ...opts }, (e) => events.push(e.t), deal);
  g.start();
  return { g, events };
}
const opt = (g: Game, s: number) => g.pending.get(s) ?? {};
function cut(g: Game, seat: number, text: string, t: 'discard' | 'riichi' = 'discard') {
  const kind = kinds(text)[0];
  const list = t === 'riichi' ? opt(g, seat).riichi : opt(g, seat).discard;
  const tile = list?.findLast((x) => kindOf(x) === kind);
  assert.notEqual(tile, undefined, `座位 ${seat} 不能打 ${text}`);
  assert.ok(g.act(seat, { t, tile: tile! }));
}
const passAll = (g: Game) => { for (const [s, o] of [...g.pending]) if (o.pass) g.act(s, { t: 'pass' }); };
const yaku = (g: Game, i = 0) => g.result!.wins[i].result.yaku.map((y) => y.name);

test('牌山：首张指示牌为倒数第 10 张，摸到指示牌前为止', () => {
  const { g } = game(rig({ hands: [JUNK1, '2222444466668s', '2222444466668s'], draws: '9s', dora: 'E' }));
  assert.equal(kindOf(g.doraIndicators()[0]), 11);
  assert.equal(g.wall.indexOf(g.doraIndicators()[0]), TILE_COUNT - 10);
  assert.equal(g.remaining, 102 - 40);
});

test('割目：点数 7 以上多翻一张，空座记为亲', () => {
  const mk = (dice: [number, number], wareme = true) =>
    game(rig({ hands: [JUNK1, '2222444466668s', '2222444466668s'], dice }), { wareme }).g;
  assert.deepEqual([mk([3, 3]).wareme, mk([3, 3]).doraCount], [null, 1]);
  assert.deepEqual([mk([3, 4]).wareme, mk([3, 4]).doraCount], [2, 2]);
  assert.equal(mk([4, 4]).wareme, 0); // 8：空座前 → 亲
  assert.equal(mk([4, 5]).wareme, 0);
  assert.equal(mk([5, 5]).wareme, 1);
  assert.equal(mk([5, 5], false).wareme, null);
});

test('拔花：自动补岭上牌，不算岭上；第四张立即各收 5 chip', () => {
  const { g, events } = game(rig({ hands: ['HHHH 234s 678s 99m P', JUNK1, '1111s 3333s EEE 59s'], draws: '4s', rinshan: '5s6sPP' }));
  assert.equal(events.filter((e) => e === 'flower').length, 4);
  assert.deepEqual(g.chips, [10, -5, -5]);
  assert.equal(g.rinshan, 4);
  g.act(0, { t: 'tsumo' });
  assert.deepEqual(yaku(g), ['天和']);
  assert.deepEqual(g.result!.chipDeltas, [30, -15, -15]);
});

test('立直后一发摸白作高目', () => {
  const { g } = game(rig({ hands: ['234s 234s 678s 99m E 6s', JUNK1, '1111s 3333s SSS 99s'], draws: '7s 1m 1s P', dora: 'N', ura: 'N' }));
  // 听 5s8s（67s）；打 E 立直
  cut(g, 0, 'E', 'riichi');
  passAll(g); cut(g, 1, '1m'); passAll(g); cut(g, 2, '1s'); passAll(g);
  assert.ok(opt(g, 0).tsumo);
  g.act(0, { t: 'tsumo' });
  const win = g.result!.wins[0];
  assert.equal(kindOf(win.winTile), 15);
  assert.ok([kinds('5s')[0], kinds('8s')[0]].includes(win.asKind!));
  assert.ok(yaku(g).includes('一发') && yaku(g).includes('两立直'));
});

test('闲家天听，第一张摸白为地和；亲家手中有白且余牌听牌为天和', () => {
  const a = game(rig({ hands: ['11133355778s 19m', '234s 234s 678s 99m 67s', JUNK1], draws: 'E P' })).g;
  cut(a, 0, 'E'); passAll(a);
  a.act(1, { t: 'tsumo' });
  assert.deepEqual(yaku(a), ['地和']);
  const b = game(rig({ hands: ['234s 234s 678s 99m 6s P', JUNK1, '1111s 3333s SSS 99s'], draws: '7s' })).g;
  b.act(0, { t: 'tsumo' });
  assert.deepEqual(yaku(b), ['天和']);
});

test('天花和：起手暗杠后岭上自摸（可连杠）', () => {
  const { g } = game(rig({ hands: ['EEEE 2222s 678s 99m', JUNK2, '1111s 3333s SSS 99s'], draws: '4s', rinshan: '5s 3s' }));
  g.act(0, { t: 'ankan', kind: kinds('E')[0] });
  assert.equal(g.doraCount, 2);
  g.act(0, { t: 'ankan', kind: kinds('2s')[0] });
  // 手牌 678s 99m 4s5s3s
  g.act(0, { t: 'tsumo' });
  assert.deepEqual(yaku(g), ['天花和']);
});

test('重复加杠：每次都翻宝牌并计杠数，全场不超过 4 杠', () => {
  const { g } = game(rig({ hands: ['5555555s 19m ESWN', JUNK2, '1111s 3333s 2222s 9s'], draws: 'P', rinshan: '1m 9m C F' }));
  g.act(0, { t: 'ankan', kind: kinds('5s')[0] });
  for (let i = 1; i <= 3; i++) {
    assert.deepEqual(opt(g, 0).kakan, [0]);
    g.act(0, { t: 'kakan', meld: 0 });
    assert.equal(g.kanCount, i + 1);
  }
  assert.equal(g.doraCount, 5);
  assert.equal(g.players[0].melds[0].tiles.length, 7);
  assert.equal(opt(g, 0).ankan, undefined);
  assert.equal(g.remaining, 102 - 8 - 40);
});

test('国士可抢暗杠，普通牌不可', () => {
  const { g } = game(rig({ hands: ['EEEE 2222s 678s 99m', '11m 9m 1199s S W N P F C', '1111s 3333s SS 789s'], draws: '4s' }));
  g.act(0, { t: 'ankan', kind: kinds('2s')[0] });
  assert.equal(g.kanCount, 1);
  g.act(0, { t: 'ankan', kind: kinds('E')[0] });
  assert.ok(opt(g, 1).ron);
  g.act(1, { t: 'ron' });
  assert.deepEqual(yaku(g), ['国士无双']);
  assert.equal(g.doraCount, 2, '被抢的杠不翻宝牌');
});

test('明杠上的加杠可以被抢', () => {
  const { g } = game(rig({
    hands: ['555s 19m EE SS WW N F', '46s 123s 789s 99m CCC', '5s 1111s 3333s 2222s'], draws: 'P 1m 9s 9s 1s 5s',
  }));
  cut(g, 0, 'P'); passAll(g); cut(g, 1, '1m'); passAll(g);
  cut(g, 2, '5s');
  assert.ok(opt(g, 1).ron && opt(g, 0).pon && opt(g, 0).daiminkan);
  g.act(0, { t: 'pon', tiles: opt(g, 0).pon![0] });
  assert.equal(g.phase, 'claim', '须等待可荣和者表态');
  g.act(1, { t: 'pass' }); // 同巡振听
  assert.equal(g.turn, 0);
  cut(g, 0, 'F'); passAll(g);
  assert.equal(g.turn, 1);
  cut(g, 1, '9s'); passAll(g); // 振听解除
  cut(g, 2, '1s'); passAll(g);
  assert.deepEqual(opt(g, 0).kakan, [0]);
  g.act(0, { t: 'kakan', meld: 0 });
  assert.ok(opt(g, 1).ron);
  g.act(1, { t: 'ron' });
  assert.ok(yaku(g).includes('抢杠'));
});

test('碰杠先到先得', () => {
  const { g } = game(rig({ hands: ['5s 19m E S W N P F C 9s 9s 1s', '555s 1111s 222s 9m P F', '555s 3333s 9999s 1m S'], draws: '1s' }));
  cut(g, 0, '5s');
  assert.ok(opt(g, 1).pon && opt(g, 2).pon);
  g.act(2, { t: 'pon', tiles: opt(g, 2).pon![0] });
  assert.equal(g.turn, 2);
  assert.equal(opt(g, 1).pon, undefined);
});

test('双响与头跳顺序', () => {
  const { g } = game(rig({ hands: ['5s 19m E S W N P F C 9s 9s 1s', '46s 222s 333s 777s 88s', '46s 222s 333s 777s 88s'], draws: '1s' }));
  cut(g, 0, '5s');
  g.act(2, { t: 'ron' });
  assert.equal(g.phase, 'claim');
  g.act(1, { t: 'ron' });
  assert.deepEqual(g.result!.wins.map((w) => w.seat), [1, 2]);
  assert.ok(yaku(g).includes('人和'));
});

test('禁止振听立直', () => {
  const { g } = game(rig({ hands: ['234s 234s 678s 99m 67s', JUNK1, '1111s 3333s SSS 99s'], draws: '5s 1m 1s E' }));
  assert.ok(opt(g, 0).tsumo);
  cut(g, 0, '5s'); passAll(g); cut(g, 1, '1m'); passAll(g); cut(g, 2, '1s'); passAll(g);
  // 打 E 仍听 5s8s，但 5s 已在河里
  assert.ok(!opt(g, 0).riichi?.some((t) => kindOf(t) === kinds('E')[0]));
});

test('7 张相同但其余不听牌：不可立直，摸到第 8 张直接和', () => {
  const { g } = game(rig({ hands: ['5555555s 19m ESWN', JUNK2, '1111s 3333s SS 999s'], draws: 'P C 1s 5s' }));
  assert.equal(opt(g, 0).riichi, undefined);
  cut(g, 0, 'P'); passAll(g); cut(g, 1, 'C'); passAll(g); cut(g, 2, '1s'); passAll(g);
  g.act(0, { t: 'tsumo' });
  assert.deepEqual(yaku(g), ['八星阵']);
});

test('立直后只允许不改变听牌的暗杠', () => {
  // 222s 34s：听 2s5s；杠 2s 会改变听牌
  const { g } = game(rig({ hands: ['222s 34s 777s EEE 99m', JUNK1, '1111s 6666s 9999s S'], draws: 'N 1m 1s 7s' }));
  cut(g, 0, 'N', 'riichi'); passAll(g); cut(g, 1, '1m'); passAll(g); cut(g, 2, '1s'); passAll(g);
  assert.deepEqual(opt(g, 0).ankan, kinds('7s'));
});

test('花色：交替时首局随机、逐局轮换（连庄也照换）；也可固定', () => {
  const { g } = game(rig({ hands: [JUNK1, '2222444466668s', '3333777788889s'], draws: '1s' }), { suit: 'alt' });
  const suits = [g.view(0).suit];
  const next = (renchan: boolean) => {
    (g as any).renchan = renchan;
    (g as any).endHand({ type: 'draw' }, { deltas: [0, 0, 0], chipDeltas: [0, 0, 0], handPoints: [], busts: [], first: null, last: null }, []);
    for (const s of [0, 1, 2]) g.act(s, { t: 'next' });
    suits.push(g.view(0).suit);
  };
  next(true); next(false); next(true);
  assert.deepEqual(suits, suits[0] === 's' ? ['s', 'p', 's', 'p'] : ['p', 's', 'p', 's']);
  const start = (suit: 's' | 'p' | 'alt') => game(rig({ hands: [JUNK1, '2222444466668s', '3333777788889s'] }), { suit }).g.suit;
  assert.deepEqual([start('s'), start('p')], ['s', 'p']);
  assert.equal(new Set(Array.from({ length: 60 }, () => start('alt'))).size, 2);
  assert.equal(g.round, 1);
});

test('九种九牌流亲', () => {
  const { g } = game(rig({ hands: [JUNK1, '2222444466668s', '3333777788889s'], draws: '1s' }));
  g.act(0, { t: 'kyuushu' });
  for (const s of [0, 1, 2]) g.act(s, { t: 'next' });
  assert.deepEqual([g.round, g.honba, g.dealer], [1, 1, 1]);
});

test('南三：亲家第二名可选择是否连庄；第一名和了止；第三名强制连庄', () => {
  const mk = (points: number[]) => {
    const deal = rig({ hands: [JUNK1, '2222444466668s', '3333777788889s'] });
    const events: string[] = [];
    const g = new Game(OPTS, (e) => events.push(e.t), deal);
    g.round = 5; g.points = points;
    g.start();
    // 直接进入流局：亲（座位 2）听牌
    g.players[2].hand = g.players[2].hand.slice(0, 13);
    (g as any).renchan = true;
    (g as any).endHand({ type: 'draw' }, { deltas: [0, 0, 0], chipDeltas: [0, 0, 0], handPoints: [], busts: [], first: null, last: null }, []);
    for (const s of [0, 1, 2]) g.act(s, { t: 'next' });
    return g;
  };
  assert.equal(mk([60000, 60000, 90000]).phase, 'final');
  assert.equal(mk([80000, 70000, 60000]).phase, 'turn');
  const a = mk([80000, 60000, 70000]);
  assert.equal(a.phase, 'stopChoice');
  a.act(2, { t: 'stop', stop: true });
  assert.equal(a.phase, 'final');
  const b = mk([80000, 60000, 70000]);
  b.act(2, { t: 'stop', stop: false });
  assert.deepEqual([b.phase, b.round, b.honba], ['turn', 5, 1]);
});

test('视图不泄露他人手牌、牌山与里宝牌', () => {
  const { g } = game(rig({ hands: [JUNK1, '2222444466668s', '3333777788889s'], draws: '1s' }));
  const v = g.view(1);
  assert.ok(v.players[0].hand.every((t) => t === -1) && v.players[2].hand.every((t) => t === -1));
  assert.equal(v.players[1].hand.length, 13);
  assert.ok(!('wall' in v));
  assert.equal(v.result, null);
});

test('杠后岭上摸到花，连续补花后自摸仍算岭上', () => {
  // 在第二巡开杠，避免成为天花和
  const c = game(rig({ hands: ['EEEE 234s 678s 99m 5s', JUNK2, '1111s 3333s SS 999s'], draws: 'P 1m 1s 6s', rinshan: 'HH7s' })).g;
  cut(c, 0, 'P'); passAll(c); cut(c, 1, '1m'); passAll(c); cut(c, 2, '1s'); passAll(c);
  c.act(0, { t: 'ankan', kind: kinds('E')[0] });
  c.act(0, { t: 'tsumo' });
  assert.ok(yaku(c).includes('岭上开花'));
});

test('禁止食替：碰后不能打出同种牌', () => {
  const { g } = game(rig({ hands: ['5s 19m E S W N P F C 9s 9s 1s', '555s 1111s 222s 9m P F', JUNK2.replace('8', '4')], draws: '1s' }));
  cut(g, 0, '5s');
  g.act(1, { t: 'pon', tiles: opt(g, 1).pon![0] });
  assert.ok(g.players[1].hand.some((t) => kindOf(t) === kinds('5s')[0]));
  assert.ok(!opt(g, 1).discard!.some((t) => kindOf(t) === kinds('5s')[0]));
});

/** 让当前打牌者面对指定的剩余张数 */
function withRemaining(g: Game, n: number): void {
  g.live = 102 - n;
  (g as any).pending.set(g.turn, (g as any).turnOptions(g.turn));
}

test('打牌时剩余不足 3 张不可立直', () => {
  const hands: [string, string, string] = ['234s 234s 678s 99m E 6s', JUNK2, '1111s 3333s SSS 99s'];
  const { g } = game(rig({ hands, draws: '7s' }));
  withRemaining(g, 3);
  assert.ok(opt(g, 0).riichi);
  withRemaining(g, 2);
  assert.equal(opt(g, 0).riichi, undefined);
});

test('最后一张打牌可以碰、不能杠，碰后打出的牌被荣和仍为河底', () => {
  const { g } = game(rig({ hands: ['5s 19m E S W N P F C 9s 9s 1s', '555s 1111s 222s 9m P F', '123s 789s 1m1m1m FF CC'], draws: '1s' }));
  withRemaining(g, 0);
  cut(g, 0, '5s');
  assert.ok(opt(g, 1).pon);
  assert.equal(opt(g, 1).daiminkan, undefined);
  g.act(1, { t: 'pon', tiles: opt(g, 1).pon![0] });
  cut(g, 1, 'F');
  g.act(0, { t: 'pass' }); // 座位 0 国士也听发
  g.act(2, { t: 'ron' });
  assert.ok(yaku(g).includes('河底捞鱼'));
});

// 随机对局：任何时刻牌、点数、chip 都必须守恒，且对局总能正常结束
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/server/game.ts';
import { countKinds, kindOf, isYaochu } from '../src/shared/tiles.ts';
import type { Action, Options } from '../src/shared/types.ts';
import { OPTS } from './helpers.ts';

const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];

/** 倾向和牌、立直、开杠的简单随机打法。wins = false 时从不立直、和牌，用来覆盖流局 */
function choose(g: Game, seat: number, o: Options, wins: boolean): Action {
  if (o.next) return { t: 'next' };
  if (o.stop) return { t: 'stop', stop: Math.random() < 0.3 };
  if (o.tsumo && (wins || !o.discard)) return { t: 'tsumo' };
  if (o.ron && (!o.pass || (wins && Math.random() < 0.9))) return { t: 'ron' };
  if (o.kyuushu && Math.random() < 0.5) return { t: 'kyuushu' };
  if (o.kakan && Math.random() < 0.8) return { t: 'kakan', meld: pick(o.kakan) };
  if (o.ankan && Math.random() < 0.8) return { t: 'ankan', kind: pick(o.ankan) };
  if (o.riichi && wins && Math.random() < 0.9) return { t: 'riichi', tile: pick(o.riichi) };
  if (o.daiminkan && Math.random() < 0.3) return { t: 'daiminkan' };
  if (o.pon && Math.random() < 0.3) return { t: 'pon', tiles: pick(o.pon) };
  if (o.pass) return { t: 'pass' };
  // 打孤张
  const c = countKinds(g.players[seat].hand);
  const lonely = (t: number) => {
    const k = kindOf(t);
    return c[k] * 3 + (isYaochu(k) ? 0 : 1) + (k >= 2 && k <= 10 ? (k > 2 ? c[k - 1] : 0) + (k < 10 ? c[k + 1] : 0) : 0);
  };
  return { t: 'discard', tile: o.discard!.reduce((a, b) => (lonely(b) < lonely(a) ? b : a)) };
}

function check(g: Game): void {
  const pts = g.points.reduce((a, b) => a + b, 0) + g.sticks * 1000;
  assert.equal(pts, 210000);
  assert.equal(g.chips.reduce((a, b) => a + b, 0), 0);
  const seen = g.players.flatMap((p) => [
    ...p.hand, ...p.flowers, ...p.melds.flatMap((m) => m.tiles),
    ...p.discards.filter((d) => d.calledBy === null).map((d) => d.tile),
  ]);
  assert.equal(new Set(seen).size, seen.length, '牌重复');
  assert.equal(seen.length, g.live + g.rinshan, '牌数不守恒');
  for (const s of [0, 1, 2]) if (g.players[s].riichi) assert.ok(!g.view(s).tenpai?.furiten, '立直后振听');
  assert.ok(g.remaining >= 0 && g.rinshan <= 8 && g.kanCount <= 4);
  if (g.phase !== 'final') assert.ok(g.pending.size > 0, `卡死于 ${g.phase}`);
}

const N = 150;
for (const [name, o] of [
  ['交替', { suit: 'alt' }], ['击飞役满+割目', { bustYakuman: true, wareme: true }], ['筒子、无 chip', { suit: 'p', chip: false }],
] as const) {
  test(`随机对局 ${N} 场：${name}`, { timeout: 60000 }, () => {
    const stat: Record<string, number> = {};
    for (let i = 0; i < N; i++) {
      const g = new Game({ ...OPTS, ...o }, (e) => {
        if (e.t !== 'result') return;
        stat[g.result!.type] = (stat[g.result!.type] ?? 0) + 1;
        for (const w of g.result!.wins) for (const y of w.result.yaku) if (y.yakuman) stat[y.name] = (stat[y.name] ?? 0) + 1;
      });
      g.start();
      for (let step = 0; g.phase !== 'final'; step++) {
        assert.ok(step < 20000, '对局未结束');
        check(g);
        const [seat, options] = pick([...g.pending]);
        assert.ok(g.act(seat, choose(g, seat, options, i % 3 > 0)), '合法操作被拒绝');
      }
      const f = g.final!;
      assert.ok(Math.abs(f.reduce((a, r) => a + r.total, 0)) < 1e-9, '马点总和不为 0');
      assert.equal(f.reduce((a, r) => a + r.points, 0), 210000);
    }
    assert.ok(stat.draw > 0 && stat.win > 0);
    console.log(name, JSON.stringify(stat));
  });
}

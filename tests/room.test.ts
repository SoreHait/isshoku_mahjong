import test from 'node:test';
import assert from 'node:assert/strict';
import { Room, type Client } from '../src/server/room.ts';
import { Game } from '../src/server/game.ts';
import { kindOf } from '../src/shared/tiles.ts';
import type { ServerMsg } from '../src/shared/types.ts';
import { OPTS, kinds, rig } from './helpers.ts';

type Frames = Extract<ServerMsg, { t: 'frames' }>;
function setup() {
  const inbox: ServerMsg[][] = [[], [], []];
  const clients: Client[] = inbox.map((box, i) => ({ uid: `uid-${i}`, name: `玩家${i}`, room: null, send: (m) => { box.push(m); } }));
  const room = new Room('12345');
  for (const c of clients) assert.equal(room.join(c), null);
  const last = (i: number) => inbox[i].findLast((m): m is Frames => m.t === 'frames')!;
  return { room, clients, inbox, last };
}

test('房间：满员、权限、开局后不可加入', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { room, clients } = setup();
  const extra: Client = { uid: 'x', name: 'x', room: null, send: null };
  assert.equal(room.join(extra), '房间已满');
  room.setOptions(clients[1], { ...room.options, chip: false });
  assert.equal(room.options.chip, true, '非房主不能改规则');
  room.start(clients[1]);
  assert.equal(room.playing, false, '非房主不能开始');
  room.start(clients[0]);
  assert.equal(room.playing, true);
  room.leave(clients[2]);
  assert.equal(room.members.length, 3, '对局中不能离开');
});

test('全员挂机也能靠计时打完整场', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { room, clients, inbox } = setup();
  room.start(clients[0]);
  for (let i = 0; room.playing; i++) {
    assert.ok(i < 40000, '对局卡住');
    t.mock.timers.tick(1000);
    for (const box of inbox) if (box.length > 50) box.splice(0, box.length - 10);
  }
  const f = inbox[0].findLast((m): m is Frames => m.t === 'frames')!;
  assert.equal(f.frames.at(-1)!.view.final!.length, 3);
});

test('记分板：跨场累计，退出后回来继续，换人或房主重置则清零', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { room, clients, inbox } = setup();
  const scores = () => inbox[0].findLast((m) => m.t === 'room')!.room.players.map((p) => p.score);
  const expected = [0, 0, 0];
  const playMatch = () => {
    room.start(clients[0]);
    const seats: Client[] = (room as any).seats;
    while (room.playing) {
      t.mock.timers.tick(1000);
      for (const box of inbox) if (box.length > 50) box.splice(0, box.length - 10);
    }
    const last = inbox[0].findLast((m): m is Frames => m.t === 'frames')!;
    for (const r of last.frames.at(-1)!.view.final!) expected[clients.indexOf(seats[r.seat])] += r.total;
    assert.deepEqual(last.scores, seats.map((c) => expected[clients.indexOf(c)]), '终局画面的累计已含本场');
  };
  assert.deepEqual(scores(), [0, 0, 0]);
  playMatch();
  assert.deepEqual(scores(), expected);
  playMatch();
  assert.deepEqual(scores(), expected);
  assert.ok(expected.some(Boolean));

  room.leave(clients[2]);
  assert.deepEqual(scores(), expected.slice(0, 2));
  clients[2] = { ...clients[2] }; // 断线重连后是新的 Client，uid 不变
  room.join(clients[2]);
  assert.deepEqual(scores(), expected, '同一人回来继续累计');

  room.resetScores(clients[1]);
  assert.deepEqual(scores(), expected, '非房主不能重置');
  room.resetScores(clients[0]);
  assert.deepEqual(scores(), [0, 0, 0]);

  expected.fill(0);
  playMatch();
  assert.deepEqual(scores(), expected, '重置后重新累计');
  room.leave(clients[2]);
  room.join({ uid: 'x', name: 'x', room: null, send: null });
  assert.deepEqual(scores(), [0, 0, 0], '换人后全部清零');
});

test('过期或非法操作被忽略；重连后收到当前局面与剩余时间', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { room, clients, last } = setup();
  room.start(clients[0]);
  const i = [0, 1, 2].find((n) => last(n).decision)!;
  const { decision, frames } = last(i);
  const { view } = frames.at(-1)!;
  const tile = view.options.discard![0];
  const other = (i + 1) % 3;
  room.act(clients[other], decision, { t: 'discard', tile });
  room.act(clients[i], decision + 99, { t: 'discard', tile });
  room.act(clients[i], decision, { t: 'discard', tile: 999 });
  assert.equal(last(i).decision, decision);

  const send = clients[i].send;
  clients[i].send = null;
  room.refresh(clients[i]);
  assert.deepEqual(last(other).online.filter((x) => !x).length, 1);
  t.mock.timers.tick(10000); // 动画约 2.7 秒 + 基本 5 秒，之后开始消耗备用时间
  clients[i].send = send;
  room.refresh(clients[i]);
  const again = last(i);
  assert.equal(again.decision, decision);
  assert.equal(again.clock!.base, 0);
  assert.ok(again.clock!.pool > 10000 && again.clock!.pool < 20000);

  room.act(clients[i], decision, { t: 'discard', tile });
  assert.notEqual(last(i).decision, decision);
});

test('立直者超时未操作时自动和牌', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  for (const [draws, loser] of [['7s 1s', 1], ['7s 1m 1s 8s', null]] as const) {
    const { room, clients } = setup();
    const deal = rig({ hands: ['234s 234s 678s 99m E 6s', '19m 55s 13s SWNPFCC', '1111s 3333s SSS 99s'], draws });
    (room as any).createGame = () => {
      const g: Game = new Game(OPTS, (ev) => { for (const s of [0, 1, 2]) (room as any).frames[s].push({ ev, view: g.view(s) }); }, deal);
      return g;
    };
    room.start(clients[0]);
    const g: Game = (room as any).game;
    const act = (seat: number, kind: number, type: 'discard' | 'riichi' = 'discard') =>
      (room as any).perform(seat, { t: type, tile: g.pending.get(seat)!.discard!.findLast((x) => kindOf(x) === kind)! });
    act(0, kinds('E')[0], 'riichi');
    if (loser) act(1, kinds('5s')[0]);
    for (let i = 0; i < 60 && !g.result; i++) t.mock.timers.tick(1000);
    assert.equal(g.result!.wins[0].seat, 0);
    assert.equal(g.result!.wins[0].loser, loser);
  }
});

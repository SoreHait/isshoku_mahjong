// 房间：成员、座位、限时，以及把对局事件分发给各玩家
import { randomInt } from 'node:crypto';
import { Game } from './game.ts';
import { frameMs } from '../shared/timing.ts';
import { TIME_LIMITS } from '../shared/types.ts';
import type { Action, Frame, Options, RoomOptions, ServerMsg } from '../shared/types.ts';

export interface Client { uid: string; name: string; send: ((m: ServerMsg) => void) | null; room: Room | null }

const SEATS = [0, 1, 2];
const RESULT_MS = 30000;      // 结算画面自动继续
const NETWORK_GRACE_MS = 500;
const AUTO_DISCARD_MS = 450;  // 立直后的自动摸切

interface Decision { id: number; options: Options; startsAt: number; base: number; timer: NodeJS.Timeout }

export class Room {
  readonly code: string;
  options: RoomOptions = { suit: 'alt', chip: true, bustYakuman: true, wareme: false, time: 0 };
  members: Client[] = []; // members[0] 为房主
  emptySince = 0;
  private scores = new Map<string, number>(); // uid -> 累计得分；首次终局后才有，退出者的也保留
  private game: Game | null = null;
  private seats: Client[] = [];
  private frames: Frame[][] = [[], [], []];
  private decisions: (Decision | null)[] = [null, null, null];
  private pools = [0, 0, 0];
  private nextId = 1;

  constructor(code: string) { this.code = code; }

  get playing(): boolean { return this.game !== null; }

  join(c: Client): string | null {
    if (this.playing) return '对局已经开始，无法加入';
    if (this.members.length >= 3) return '房间已满';
    if (!this.scores.has(c.uid)) this.scores.clear(); // 换人了
    this.members.push(c);
    c.room = this;
    this.broadcastRoom();
    return null;
  }

  leave(c: Client): void {
    if (this.playing) return;
    this.members = this.members.filter((m) => m !== c);
    c.room = null;
    c.send?.({ t: 'lobby' });
    this.broadcastRoom();
  }

  setOptions(c: Client, o: RoomOptions): void {
    if (c !== this.members[0] || this.playing) return;
    this.options = {
      suit: o.suit === 's' || o.suit === 'p' ? o.suit : 'alt',
      chip: !!o.chip, bustYakuman: !!o.bustYakuman, wareme: !!o.wareme,
      time: TIME_LIMITS[o.time] ? o.time : 0,
    };
    this.broadcastRoom();
  }

  resetScores(c: Client): void {
    if (c !== this.members[0] || this.playing) return;
    this.scores.clear();
    this.broadcastRoom();
  }

  /** 连接状态或名字变化 */
  refresh(c: Client): void {
    this.broadcastRoom();
    if (!this.playing) return;
    const seat = this.seats.indexOf(c);
    if (c.send) this.send(seat, [{ ev: { t: 'sync' }, view: this.game!.view(seat) }]);
    for (const s of SEATS) if (s !== seat) this.send(s, []);
  }

  broadcastRoom(): void {
    this.emptySince = this.members.some((m) => m.send) ? 0 : this.emptySince || Date.now();
    for (const me of this.members) {
      me.send?.({
        t: 'room',
        room: {
          code: this.code, options: this.options, playing: this.playing,
          players: this.members.map((m, i) => ({ name: m.name, online: !!m.send, host: i === 0, me: m === me, score: this.scores.get(m.uid) ?? 0 })),
        },
      });
    }
  }

  start(c: Client): void {
    if (c !== this.members[0] || this.playing || this.members.length !== 3) return;
    this.seats = [...this.members];
    for (let i = 2; i > 0; i--) {
      const j = randomInt(i + 1);
      [this.seats[i], this.seats[j]] = [this.seats[j], this.seats[i]];
    }
    const game = this.createGame();
    this.game = game;
    this.broadcastRoom();
    game.start();
    this.flush();
  }

  protected createGame(): Game {
    const game: Game = new Game(this.options, (ev) => {
      if (ev.t === 'deal') this.pools = SEATS.map(() => TIME_LIMITS[this.options.time][1] * 1000);
      for (const s of SEATS) this.frames[s].push({ ev, view: game.view(s) });
    });
    return game;
  }

  act(c: Client, id: number, action: Action): void {
    const seat = this.seats.indexOf(c);
    const d = this.decisions[seat];
    if (!this.game || !d || d.id !== id) return; // 过期的操作
    this.perform(seat, action);
  }

  private perform(seat: number, action: Action): void {
    const d = this.decisions[seat]!;
    if (!this.game!.act(seat, action)) return;
    if (!d.options.next) {
      const over = Date.now() - d.startsAt - d.base;
      this.pools[seat] = Math.max(0, this.pools[seat] - Math.max(0, over));
    }
    this.flush();
  }

  /** 发送累积的事件，并为新的待决操作开始计时 */
  private flush(): void {
    const game = this.game!;
    if (game.phase === 'final') { // 先计入累计，终局画面要用
      for (const r of game.final!) {
        const { uid } = this.seats[r.seat];
        this.scores.set(uid, (this.scores.get(uid) ?? 0) + r.total);
      }
    }
    const animation = this.frames[0].reduce((n, f) => n + frameMs(f.ev), 0);
    for (const s of SEATS) {
      const options = game.pending.get(s);
      const old = this.decisions[s];
      const changed = old?.options !== options;
      if (changed) {
        if (old) clearTimeout(old.timer);
        this.decisions[s] = options ? this.newDecision(s, options, animation) : null;
      }
      const frames = this.frames[s];
      this.frames[s] = [];
      if (frames.length || changed) this.send(s, [...frames, { ev: { t: 'sync' }, view: game.view(s) }]);
    }
    if (game.phase === 'final') {
      this.game = null;
      this.decisions = [null, null, null];
      this.broadcastRoom();
    }
  }

  private newDecision(seat: number, options: Options, animation: number): Decision {
    const forced = options.discard?.length === 1 && Object.keys(options).length === 1 && this.game!.players[seat].riichi > 0;
    const base = options.next ? RESULT_MS : forced ? AUTO_DISCARD_MS : TIME_LIMITS[this.options.time][0] * 1000;
    const pool = options.next || forced ? 0 : this.pools[seat];
    const startsAt = Date.now() + animation + (forced ? 0 : NETWORK_GRACE_MS);
    const timer = setTimeout(() => this.perform(seat, this.defaultAction(seat, options)), startsAt + base + pool - Date.now());
    return { id: this.nextId++, options, startsAt, base, timer };
  }

  private defaultAction(seat: number, o: Options): Action {
    if (o.next) return { t: 'next' };
    if (o.stop) return { t: 'stop', stop: false };
    if (o.pass) return { t: 'pass' };
    if (o.ron) return { t: 'ron' }; // 立直后不可见逃
    if (o.tsumo && !o.discard) return { t: 'tsumo' };
    const p = this.game!.players[seat];
    return { t: 'discard', tile: p.drawn ?? o.discard!.at(-1)! };
  }

  private send(seat: number, frames: Frame[]): void {
    const d = this.decisions[seat];
    const used = d ? Math.max(0, Date.now() - d.startsAt) : 0;
    this.seats[seat].send?.({
      t: 'frames', frames,
      names: this.seats.map((c) => c.name), online: this.seats.map((c) => !!c.send),
      scores: this.seats.map((c) => this.scores.get(c.uid) ?? 0),
      decision: d?.id ?? 0,
      clock: d && {
        base: Math.max(0, d.base - used),
        pool: d.options.next ? 0 : Math.max(0, this.pools[seat] - Math.max(0, used - d.base)),
      },
    });
  }
}

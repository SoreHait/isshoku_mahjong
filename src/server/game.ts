// 一场对局的状态机（东南战）。只依赖输入的操作，不含计时与网络。
import { randomInt } from 'node:crypto';
import {
  EAST, SOUTH, HAKU, FLOWER, HIDDEN, TILE_COUNT, countKinds, isRed, isYaochu, kindOf, sortTiles, type Suit,
} from '../shared/tiles.ts';
import type {
  Action, Discard, FinalRow, GameEvent, GameView, HandResult, Meld, Options, RoomOptions, Tenpai, WinResult, WinView,
} from '../shared/types.ts';
import { evaluate, better, type WinCtx } from './yaku.ts';
import { waits, starWaits } from './shape.ts';
import { titleOf } from './points.ts';
import {
  START_POINTS, finalScores, ranking, settleDraw, settleNagashi, settleWins, type Settlement, type Table, type Winner,
} from './settle.ts';

const SEATS = [0, 1, 2];
const FIRST_DORA = TILE_COUNT - 10; // 后数 8 张（4 栋）之后，第 5 栋的上面那张
const MAX_KANS = 4;

interface Player {
  hand: number[];          // 门内牌；drawn 也在其中
  drawn: number | null;
  melds: Meld[];
  flowers: number[];
  discards: Discard[];
  riichi: 0 | 1 | 2;
  ippatsu: boolean;
  tempFuriten: boolean;    // 同巡振听
  firstKans: number;       // 起手第一巡内自己连续开杠的次数
  pao: { sangen: number | null; sushi: number | null };
}

type DrawSource = 'live' | 'rinshan' | 'flower';
type Phase = 'turn' | 'claim' | 'chankan' | 'result' | 'stopChoice' | 'final';

export interface Deal { wall: number[]; dice: [number, number] }

export function randomDeal(): Deal {
  const wall = Array.from({ length: TILE_COUNT }, (_, i) => i);
  for (let i = wall.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [wall[i], wall[j]] = [wall[j], wall[i]];
  }
  return { wall, dice: [randomInt(1, 7), randomInt(1, 7)] };
}

const sameSet = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x));

export class Game {
  readonly opts: RoomOptions;
  phase: Phase = 'turn';
  points = [START_POINTS, START_POINTS, START_POINTS];
  chips = [0, 0, 0];
  round = 0;
  honba = 0;
  sticks = 0;
  private deposit = 0;     // 开局时留在场上的供托；本局新出的立直棒不计入
  final: FinalRow[] | null = null;
  result: HandResult | null = null;

  /** 每个座位当前可做的操作；没有条目即无需操作 */
  pending = new Map<number, Options>();

  private handCount = 0;   // 已开始的局数（含连庄）
  private readonly suitOffset = randomInt(2); // 交替时首局花色随机

  // 本局状态
  wall: number[] = [];
  dice: [number, number] = [1, 1];
  wareme: number | null = null;
  live = 0;
  rinshan = 0;
  doraCount = 1;
  kanCount = 0;
  calls = 0;               // 已成立的鸣牌、开杠次数（打断一发与第一巡）
  turn = 0;
  players: Player[] = [];
  private lastDraw: DrawSource = 'live';
  private claimTile: { seat: number; tile: number; ankan: boolean } | null = null;
  private rons: number[] = [];
  private call: { seat: number; pon: number[] | null } | null = null; // pon = null 表示大明杠
  private riichiPending = false;
  private settlement: Settlement | null = null;
  private renchan = false;

  private readonly emit: (ev: GameEvent) => void;
  private readonly deal: () => Deal;

  constructor(opts: RoomOptions, emit: (ev: GameEvent) => void, deal: () => Deal = randomDeal) {
    this.opts = opts;
    this.emit = emit;
    this.deal = deal;
  }

  start(): void { this.startHand(); }

  /** 交替时索子局与筒子局逐局轮换（连庄也照换） */
  get suit(): Suit {
    if (this.opts.suit !== 'alt') return this.opts.suit;
    return this.handCount % 2 === this.suitOffset ? 's' : 'p';
  }
  get dealer(): number { return this.round % 3; }
  /** 当前最后一张指示牌的位置，也是牌山可摸部分的终点 */
  private get lastDora(): number { return FIRST_DORA - 2 * (this.doraCount - 1); }
  get remaining(): number { return this.lastDora - this.live; }
  /** 开门方位。0..2 为座位，3 为空座 */
  get breakPos(): number { return (this.dealer + this.dice[0] + this.dice[1] - 1) % 4; }
  doraIndicators(): number[] { return this.indicators(0); }
  private uraIndicators(): number[] { return this.indicators(1); }
  private indicators(offset: number): number[] {
    return Array.from({ length: this.doraCount }, (_, i) => this.wall[FIRST_DORA - 2 * i + offset]);
  }

  // ───────────── 开局 ─────────────

  private startHand(): void {
    this.handCount++;
    const { wall, dice } = this.deal();
    this.wall = wall;
    this.dice = dice;
    this.live = this.rinshan = this.kanCount = this.calls = 0;
    this.doraCount = 1;
    this.wareme = null;
    if (this.opts.wareme && dice[0] + dice[1] >= 7) {
      this.doraCount = 2;
      this.wareme = this.breakPos === 3 ? this.dealer : this.breakPos;
    }
    this.deposit = this.sticks;
    this.result = null;
    this.settlement = null;
    this.claimTile = null;
    this.riichiPending = false;
    this.pending.clear();
    this.players = SEATS.map(() => ({
      hand: [], drawn: null, melds: [], flowers: [], discards: [], riichi: 0, ippatsu: false,
      tempFuriten: false, firstKans: 0, pao: { sangen: null, sushi: null },
    }));
    for (const n of [4, 4, 4, 1]) {
      for (let i = 0; i < 3; i++) {
        const p = this.players[(this.dealer + i) % 3];
        for (let j = 0; j < n; j++) p.hand.push(this.wall[this.live++]);
      }
    }
    for (const p of this.players) p.hand = sortTiles(p.hand);
    this.phase = 'turn';
    this.turn = this.dealer;
    this.emit({ t: 'deal' });
    this.draw('live');
  }

  // ───────────── 摸牌 ─────────────

  private nextRinshan(): number {
    const n = this.rinshan++;
    return this.wall[TILE_COUNT - 2 - 2 * Math.floor(n / 2) + (n % 2)];
  }

  private draw(source: DrawSource): void {
    const seat = this.turn;
    const p = this.players[seat];
    const take = (src: DrawSource) => {
      p.hand = sortTiles(p.hand);
      p.drawn = src === 'live' ? this.wall[this.live++] : this.nextRinshan();
      p.hand.push(p.drawn);
      this.lastDraw = src;
      this.emit({ t: 'draw', seat });
    };
    this.phase = 'turn';
    this.pending.clear();
    take(source);
    // 拔花只是去岭上补一张，不算鸣牌；单纯拔花后自摸也不算岭上
    for (;;) {
      const flower = p.hand.find((t) => kindOf(t) === FLOWER);
      if (flower === undefined) break;
      p.hand = p.hand.filter((t) => t !== flower);
      p.flowers.push(flower);
      p.drawn = null;
      this.emit({ t: 'flower', seat });
      if (p.flowers.length === 4 && this.opts.chip) {
        for (const s of SEATS) this.chips[s] += s === seat ? 10 : -5;
        this.emit({ t: 'fourFlowers', seat });
      }
      // 杠后岭上摸到花，无论连续补几张，最终自摸仍算最初那个杠的岭上
      take(source === 'rinshan' ? 'rinshan' : 'flower');
    }
    this.pending.set(seat, this.turnOptions(seat));
  }

  private get canKan(): boolean {
    // 需要有新的指示牌可翻（该牌尚未被摸走），且全场不承认第 5 个杠子
    return this.kanCount < MAX_KANS && this.lastDora - 2 >= this.live;
  }

  private isFirstTurn(p: Player): boolean {
    return p.discards.length === 0 && this.calls === p.firstKans;
  }

  private turnOptions(seat: number): Options {
    const p = this.players[seat];
    const o: Options = {};
    const counts = countKinds(p.hand);
    if (this.evalTsumo(seat)) o.tsumo = true;
    const mustWin = p.riichi > 0 && !!o.tsumo; // 立直后不可见逃：和牌张不能打出，但可以用来开杠
    if (this.isFirstTurn(p) && !p.melds.length && counts.filter((n, k) => n && isYaochu(k)).length >= 9) o.kyuushu = true;
    if (this.canKan) {
      const ankan = counts.map((n, k) => (n >= 4 ? k : -1)).filter((k) => k >= 0 && this.ankanAllowed(p, k));
      if (ankan.length) o.ankan = ankan;
      const kakan = p.melds.map((_, i) => i).filter((i) =>
        p.riichi ? kindOf(p.drawn!) === p.melds[i].kind && !this.kanFuriten(p) : counts[p.melds[i].kind] > 0);
      if (kakan.length) o.kakan = kakan;
    }
    if (mustWin) return o;
    o.discard = p.riichi ? [p.drawn!] : [...p.hand];
    if (!p.riichi) {
      this.addTenpai(p, o);
      const riichi = this.riichiDiscards(seat, o.tenpai);
      if (riichi.length) o.riichi = riichi;
    }
    return o;
  }

  /** 附上各张打牌之后的听牌 */
  private addTenpai(p: Player, o: Options): void {
    const tenpai: Record<number, Tenpai> = {};
    for (const t of new Map(o.discard!.map((x) => [kindOf(x), x])).values()) {
      const r = this.tenpai(p, p.hand.filter((x) => x !== t), t);
      if (r) tenpai[kindOf(t)] = r;
    }
    if (Object.keys(tenpai).length) o.tenpai = tenpai;
  }

  /** 立直后杠刚摸的牌会凑满 7 张同种牌、而第 8 张已被自己打出：成八星阵振听 */
  private kanFuriten(p: Player): boolean {
    const kind = kindOf(p.drawn!);
    return starWaits(p.hand, p.melds).includes(kind) && p.discards.some((d) => kindOf(d.tile) === kind);
  }

  /** 立直后只允许不改变听牌形状、不造成振听的暗杠 */
  private ankanAllowed(p: Player, kind: number): boolean {
    if (!p.riichi) return true;
    if (kindOf(p.drawn!) !== kind || this.kanFuriten(p)) return false;
    const before = waits(p.hand.filter((t) => t !== p.drawn));
    return sameSet(before, waits(this.takeAnkan(p, kind).rest));
  }

  private takeAnkan(p: Player, kind: number): { rest: number[]; meld: Meld } {
    const tiles = sortTiles(p.hand.filter((t) => kindOf(t) === kind)).slice(0, 4);
    return {
      rest: p.hand.filter((t) => !tiles.includes(t)),
      meld: { type: 'kan', kind, tiles, open: false, from: null, called: null },
    };
  }

  private riichiDiscards(seat: number, tenpai: Options['tenpai']): number[] {
    const p = this.players[seat];
    if (p.melds.some((m) => m.open) || this.points[seat] < 1000 || this.remaining < 3) return []; // 须保证自己还能再摸一张
    return p.hand.filter((t) => {
      const r = tenpai?.[kindOf(t)];
      return r && r.waits.length > 0 && !r.furiten; // 禁止振听立直
    });
  }

  // ───────────── 和牌判定 ─────────────

  private baseCtx(seat: number): Omit<WinCtx, 'closed' | 'winKind' | 'winTile' | 'tsumo'> {
    const p = this.players[seat];
    return {
      suit: this.suit,
      melds: p.melds,
      seatWind: EAST + (seat - this.dealer + 3) % 3,
      roundWind: this.round < 3 ? EAST : SOUTH,
      riichi: p.riichi,
      ippatsu: p.ippatsu,
      rinshan: false,
      chankan: false,
      lastTile: false,
      first: null,
      doraInd: this.doraIndicators().map(kindOf),
      uraInd: this.uraIndicators().map(kindOf),
      flowers: p.flowers.length,
    };
  }

  private evalTsumo(seat: number): { result: WinResult; tile: number; kind: number } | null {
    const p = this.players[seat];
    if (p.drawn === null) return null;
    const first = this.isFirstTurn(p)
      ? (seat === this.dealer ? (p.firstKans ? 'tenka' : 'tenhou') : (p.firstKans ? 'chiika' : 'chiihou'))
      : null;
    const base = {
      ...this.baseCtx(seat), tsumo: true, first,
      rinshan: this.lastDraw === 'rinshan',
      lastTile: this.remaining === 0 && this.lastDraw !== 'rinshan',
    } as const;
    let best: { result: WinResult; tile: number; kind: number } | null = null;
    const attempt = (tile: number, kind: number) => {
      const result = evaluate({ ...base, closed: p.hand.filter((t) => t !== tile), winTile: tile, winKind: kind });
      if (result && better(result, best?.result ?? null) === result) best = { result, tile, kind };
    };
    // 天和没有确定的和牌张，任取一张作自摸牌
    const drawn = first === 'tenhou' ? p.hand : [p.drawn];
    for (const t of drawn) attempt(t, kindOf(t));
    // 白当高目：立直一发自摸、天和、地和（含天地花和）
    if (first || (p.riichi && p.ippatsu)) {
      for (const t of drawn) {
        if (kindOf(t) !== HAKU) continue;
        const closed = p.hand.filter((x) => x !== t);
        const w = waits(closed);
        if (w.length) for (const k of new Set([...w, ...starWaits(closed, p.melds)])) attempt(t, k);
      }
    }
    return best;
  }

  private allWaits(p: Player, hand = p.hand): number[] {
    return [...new Set([...waits(hand), ...starWaits(hand, p.melds)])];
  }

  /** hand 的听牌与振听；给出 cut 时为打出它之后的情形 */
  private tenpai(p: Player, hand: number[], cut?: number): Tenpai | null {
    const w = this.allWaits(p, hand);
    if (!w.length) return null;
    // 同巡振听在打牌时解除，故打出后只看牌河
    const furiten = cut === undefined ? this.isFuriten(p, hand)
      : [...p.discards.map((d) => d.tile), cut].some((t) => w.includes(kindOf(t)));
    return { waits: waits(hand), star: starWaits(hand, p.melds), furiten };
  }

  private isFuriten(p: Player, hand = p.hand): boolean {
    if (p.tempFuriten) return true;
    const w = this.allWaits(p, hand);
    return p.discards.some((d) => w.includes(kindOf(d.tile)));
  }

  private evalRon(seat: number, tile: number, chankan: boolean): WinResult | null {
    const p = this.players[seat];
    if (!this.allWaits(p).includes(kindOf(tile)) || this.isFuriten(p)) return null;
    return evaluate({
      ...this.baseCtx(seat), closed: p.hand, winTile: tile, winKind: kindOf(tile), tsumo: false, chankan,
      lastTile: !chankan && this.remaining === 0,
      first: !chankan && seat !== this.dealer && p.discards.length === 0 && this.calls === 0 ? 'renhou' : null,
    });
  }

  // ───────────── 操作入口 ─────────────

  /** 执行操作；不合法时返回 false 且状态不变 */
  act(seat: number, a: Action): boolean {
    const o = this.pending.get(seat);
    if (!o) return false;
    switch (a.t) {
      case 'discard': if (!o.discard?.includes(a.tile)) return false; this.discard(seat, a.tile, false); return true;
      case 'riichi': if (!o.riichi?.includes(a.tile)) return false; this.discard(seat, a.tile, true); return true;
      case 'ankan': if (!o.ankan?.includes(a.kind)) return false; this.ankan(seat, a.kind); return true;
      case 'kakan': if (!o.kakan?.includes(a.meld)) return false; this.kakan(seat, a.meld); return true;
      case 'tsumo': if (!o.tsumo) return false; this.tsumo(seat); return true;
      case 'kyuushu': if (!o.kyuushu) return false; this.kyuushu(seat); return true;
      case 'ron':
        if (!o.ron) return false;
        this.pending.delete(seat);
        this.rons.push(seat);
        this.resolveClaims();
        return true;
      case 'pass':
        if (!o.pass) return false;
        this.pending.delete(seat);
        this.resolveClaims();
        return true;
      case 'pon':
      case 'daiminkan': {
        const pon = a.t === 'pon' ? a.tiles : null;
        if (pon ? !o.pon?.some((c) => sameSet(c, pon)) : !o.daiminkan) return false;
        // 发声优先：先到先得，其他人的碰杠立即失效；但仍需等待可荣和者表态
        this.pending.delete(seat);
        this.call = { seat, pon };
        for (const [s, x] of this.pending) {
          if (!x.ron) this.pending.delete(s);
          else if (x.pass) this.pending.set(s, { ron: true, pass: true });
        }
        this.resolveClaims();
        return true;
      }
      case 'next':
        if (!o.next) return false;
        this.pending.delete(seat);
        if (!this.pending.size) this.afterResult();
        return true;
      case 'stop':
        if (!o.stop) return false;
        this.pending.clear();
        if (a.stop) this.finish();
        else this.nextHand();
        return true;
    }
  }

  // ───────────── 打牌与鸣牌 ─────────────

  private discard(seat: number, tile: number, riichi: boolean): void {
    const p = this.players[seat];
    this.pending.clear();
    const tsumogiri = tile === p.drawn;
    p.ippatsu = false;
    p.tempFuriten = false;
    if (riichi) {
      p.riichi = this.isFirstTurn(p) && !p.melds.length ? 2 : 1;
      this.riichiPending = true;
      this.emit({ t: 'riichi', seat });
    }
    p.hand = sortTiles(p.hand.filter((t) => t !== tile));
    p.drawn = null;
    p.discards.push({ tile, tsumogiri, riichi, calledBy: null });
    this.claimTile = { seat, tile, ankan: false };
    this.rons = [];
    this.call = null;
    this.phase = 'claim';

    const kind = kindOf(tile);
    for (const s of [(seat + 1) % 3, (seat + 2) % 3]) {
      const q = this.players[s];
      const o: Options = {};
      if (this.evalRon(s, tile, false)) o.ron = true;
      if (!q.riichi) { // 河底牌也可以碰；杠则因无新指示牌而不可能
        const same = q.hand.filter((t) => kindOf(t) === kind);
        const canCut = q.hand.some((t) => kindOf(t) !== kind); // 禁止食替，碰后须有别的牌可打
        const combos = new Map<string, number[]>(); // 区分是否使用赤牌
        for (let i = 0; i < same.length; i++) {
          for (let j = i + 1; j < same.length; j++) {
            const pair = [same[i], same[j]];
            const key = String(pair.filter(isRed).length);
            if (!combos.has(key)) combos.set(key, pair);
          }
        }
        if (combos.size && canCut) o.pon = [...combos.values()];
        if (same.length >= 3 && this.canKan) o.daiminkan = true;
      }
      if (o.ron || o.pon || o.daiminkan) this.pending.set(s, q.riichi ? o : { ...o, pass: true }); // 立直后不可见逃
    }
    this.emit({ t: 'discard', seat, tile, tsumogiri });
    if (!this.pending.size) this.resolveClaims();
  }

  private resolveClaims(): void {
    if (this.phase !== 'claim' && this.phase !== 'chankan') return;
    if (this.rons.length || this.call) {
      // 已有人荣和或鸣牌时，只需等待其余可荣和者
      for (const [s, o] of this.pending) if (!o.ron) this.pending.delete(s);
    }
    if (this.pending.size) return;
    const { seat: from, tile } = this.claimTile!;
    if (this.rons.length) { this.ron(); return; }

    // 见逃：听牌张未荣和者进入同巡振听（立直者必须荣和，不会见逃）
    for (const s of SEATS) {
      const q = this.players[s];
      if (s === from || !this.allWaits(q).includes(kindOf(tile))) continue;
      // 暗杠只有国士能抢，其他听牌者不算见逃
      if (this.claimTile!.ankan && !this.evalRonIgnoringFuriten(s, tile)) continue;
      q.tempFuriten = true;
    }

    if (this.phase === 'chankan') { this.establishKan(from); return; }

    if (this.riichiPending) {
      this.riichiPending = false;
      this.points[from] -= 1000;
      this.sticks++;
      this.players[from].ippatsu = true;
    }
    if (this.call) { this.takeCall(from, tile); return; }
    if (this.remaining <= 0) { this.exhaust(); return; }
    this.turn = (from + 1) % 3;
    this.draw('live');
  }

  private takeCall(from: number, tile: number): void {
    const { seat, pon } = this.call!;
    const p = this.players[seat];
    const kind = kindOf(tile);
    const used = pon ?? sortTiles(p.hand.filter((t) => kindOf(t) === kind)).slice(0, 3);
    p.hand = p.hand.filter((t) => !used.includes(t));
    const type = pon ? 'pon' : 'kan';
    p.melds.push({ type, kind, tiles: [...used, tile], open: true, from, called: tile });
    this.players[from].discards.at(-1)!.calledBy = seat;
    this.updatePao(p, kind, from);
    this.turn = seat;
    this.call = null;
    if (type === 'kan') {
      this.emit({ t: 'daiminkan', seat });
      this.establishKan(seat);
      return;
    }
    this.breakTurn();
    this.phase = 'turn';
    this.pending.clear();
    const o: Options = { discard: p.hand.filter((t) => kindOf(t) !== kind) }; // 禁止食替
    this.addTenpai(p, o);
    this.pending.set(seat, o);
    this.emit({ t: 'pon', seat });
  }

  /** 包牌：喂出第三组三元牌、第三或第四组风牌的人 */
  private updatePao(p: Player, kind: number, from: number): void {
    const count = (lo: number, hi: number) => p.melds.filter((m) => m.kind >= lo && m.kind <= hi).length;
    if (kind >= HAKU && count(HAKU, HAKU + 2) === 3) p.pao.sangen = from;
    if (kind >= EAST && kind < HAKU && count(EAST, EAST + 3) >= 3) p.pao.sushi = from;
  }

  private breakTurn(): void {
    this.calls++;
    for (const q of this.players) q.ippatsu = false;
  }

  // ───────────── 杠 ─────────────

  private ankan(seat: number, kind: number): void {
    const p = this.players[seat];
    const { rest, meld } = this.takeAnkan(p, kind);
    p.hand = sortTiles(rest);
    p.drawn = null;
    p.melds.push(meld);
    this.emit({ t: 'ankan', seat });
    this.askChankan(seat, meld.tiles[3], true);
  }

  private kakan(seat: number, index: number): void {
    const p = this.players[seat];
    const meld = p.melds[index];
    const tile = p.riichi ? p.drawn! : sortTiles(p.hand.filter((t) => kindOf(t) === meld.kind))[0];
    p.hand = sortTiles(p.hand.filter((t) => t !== tile));
    p.drawn = null;
    p.melds[index] = { ...meld, type: 'kan', tiles: [...meld.tiles, tile] };
    this.emit({ t: 'kakan', seat });
    // 基础杠为暗杠时，后续加杠也算暗杠
    this.askChankan(seat, tile, !meld.open);
  }

  private evalRonIgnoringFuriten(seat: number, tile: number): boolean {
    const p = this.players[seat];
    return !p.melds.length && isYaochu(kindOf(tile))
      && !!evaluate({ ...this.baseCtx(seat), closed: p.hand, winTile: tile, winKind: kindOf(tile), tsumo: false, chankan: true })
        ?.yaku.some((y) => y.name.startsWith('国士'));
  }

  private askChankan(seat: number, tile: number, ankan: boolean): void {
    this.phase = 'chankan';
    this.pending.clear();
    this.claimTile = { seat, tile, ankan };
    this.rons = [];
    this.call = null;
    for (const s of [(seat + 1) % 3, (seat + 2) % 3]) {
      if (ankan && !this.evalRonIgnoringFuriten(s, tile)) continue;
      if (this.evalRon(s, tile, true)) this.pending.set(s, this.players[s].riichi ? { ron: true } : { ron: true, pass: true });
    }
    if (!this.pending.size) this.resolveClaims();
  }

  /** 杠成立：翻新宝牌并摸岭上牌 */
  private establishKan(seat: number): void {
    const p = this.players[seat];
    const first = this.isFirstTurn(p);
    this.breakTurn();
    if (first) p.firstKans++;
    this.kanCount++;
    this.doraCount++;
    this.emit({ t: 'dora' });
    this.turn = seat;
    this.draw('rinshan');
  }

  // ───────────── 局的结束 ─────────────

  private table(): Table {
    return {
      points: this.points, dealer: this.dealer, honba: this.honba, sticks: this.sticks, wareme: this.wareme,
      chip: this.opts.chip, bustYakuman: this.opts.bustYakuman,
    };
  }

  private tsumo(seat: number): void {
    const { result, tile, kind } = this.evalTsumo(seat)!;
    this.emit({ t: 'tsumo', seat });
    this.win([{ seat, result, tile, kind }], null);
  }

  private ron(): void {
    const { seat: from, tile } = this.claimTile!;
    const chankan = this.phase === 'chankan';
    // 立直宣言牌被荣和时立直不成立（不付供托）
    if (this.riichiPending) this.players[from].riichi = 0;
    this.riichiPending = false;
    const order = [(from + 1) % 3, (from + 2) % 3].filter((s) => this.rons.includes(s));
    const wins = order.map((s) => ({ seat: s, result: this.evalRon(s, tile, chankan)!, tile, kind: kindOf(tile) }));
    for (const s of order) this.emit({ t: 'ron', seat: s });
    this.win(wins, from);
  }

  private win(wins: { seat: number; result: WinResult; tile: number; kind: number }[], loser: number | null): void {
    const winners: Winner[] = wins.map(({ seat, result }) => {
      const { sangen, sushi } = this.players[seat].pao;
      if (sangen !== null && result.paoMult.sangen) return { seat, loser, result, pao: sangen, paoMult: result.paoMult.sangen };
      if (sushi !== null && result.paoMult.sushi) return { seat, loser, result, pao: sushi, paoMult: result.paoMult.sushi };
      return { seat, loser, result, pao: null, paoMult: 0 };
    });
    const s = settleWins(this.table(), winners);
    this.sticks = 0;
    this.renchan = wins.some((w) => w.seat === this.dealer);
    const views: WinView[] = wins.map((w, i) => {
      const p = this.players[w.seat];
      return {
        seat: w.seat, loser, pao: winners[i].pao,
        closed: sortTiles(p.hand.filter((t) => t !== w.tile)), melds: p.melds,
        winTile: w.tile, asKind: kindOf(w.tile) === w.kind ? null : w.kind,
        flowers: p.flowers.length, riichi: p.riichi > 0,
        result: w.result, points: s.handPoints[i], title: titleOf(w.result),
      };
    });
    this.endHand({ type: 'win', wins: views, uraInd: views.some((w) => w.riichi) ? this.uraIndicators() : [] }, s, wins.map((w) => w.seat));
  }

  private exhaust(): void {
    const tenpai = SEATS.filter((s) => waits(this.players[s].hand).length > 0);
    const nagashi = [0, 1, 2].map((i) => (this.dealer + i) % 3).filter((s) =>
      this.players[s].discards.length > 0
      && this.players[s].discards.every((d) => isYaochu(kindOf(d.tile)) && d.calledBy === null));
    this.renchan = tenpai.includes(this.dealer);
    const s = nagashi.length ? settleNagashi(this.table(), nagashi) : settleDraw(this.table(), tenpai);
    this.endHand({ type: nagashi.length ? 'nagashi' : 'draw', nagashi, tenpai }, s, tenpai);
  }

  private kyuushu(seat: number): void {
    this.emit({ t: 'kyuushu', seat });
    this.renchan = false; // 九种九牌流亲
    this.endHand({ type: 'kyuushu' }, {
      deltas: [0, 0, 0], chipDeltas: [0, 0, 0], handPoints: [], busts: [], first: null, last: null,
    }, [seat]);
  }

  private endHand(r: Partial<HandResult> & Pick<HandResult, 'type'>, s: Settlement, reveal: number[]): void {
    for (const i of SEATS) {
      this.points[i] += s.deltas[i];
      this.chips[i] += s.chipDeltas[i];
    }
    this.settlement = s;
    this.result = {
      wins: [], nagashi: [], tenpai: [], uraInd: [], ...r,
      hands: Object.fromEntries(reveal.map((x) => [x, [...this.players[x].hand]])),
      doraInd: this.doraIndicators(),
      deltas: s.deltas, chipDeltas: s.chipDeltas, points: [...this.points],
      busts: s.busts, bustYakuman: s.first !== null,
    };
    this.phase = 'result';
    this.pending.clear();
    for (const i of SEATS) this.pending.set(i, { next: true });
    this.emit({ t: 'result' });
  }

  private afterResult(): void {
    const s = this.settlement!;
    if (s.busts.length || this.points.some((p) => p < 0)) { this.finish(); return; }
    if (this.round === 5) {
      if (!this.renchan) { this.finish(); return; }
      const rank = ranking(this.points).indexOf(this.dealer);
      if (rank === 0) { this.finish(); return; }
      if (rank === 1) {
        this.phase = 'stopChoice';
        this.pending.set(this.dealer, { stop: true });
        this.emit({ t: 'choice' });
        return;
      }
    }
    this.nextHand();
  }

  private nextHand(): void {
    this.honba = this.renchan || this.result!.type !== 'win' ? this.honba + 1 : 0;
    if (!this.renchan) this.round++;
    this.startHand();
  }

  private finish(): void {
    this.final = finalScores(this.points, this.chips, this.settlement!, this.sticks);
    this.phase = 'final';
    this.pending.clear();
    this.emit({ t: 'final' });
  }

  // ───────────── 视图 ─────────────

  view(me: number): GameView {
    const my = this.players[me];
    return {
      me, suit: this.suit, round: this.round, dealer: this.dealer, honba: this.honba, deposit: this.deposit,
      dice: this.dice, breakPos: this.breakPos, wareme: this.wareme,
      drawn: this.live, rinshan: this.rinshan, remaining: this.remaining, dora: this.doraIndicators(),
      turn: this.turn,
      players: this.players.map((p, s) => ({
        points: this.points[s], chips: this.chips[s],
        hand: s === me || this.result?.hands[s] ? [...p.hand] : p.hand.map(() => HIDDEN),
        hasDrawn: p.drawn !== null,
        melds: [...p.melds], flowers: [...p.flowers], discards: p.discards.map((d) => ({ ...d })), riichi: p.riichi > 0,
      })),
      tenpai: this.tenpai(my, my.hand.filter((t) => t !== my.drawn)),
      options: this.pending.get(me) ?? {},
      lastDiscard: this.phase === 'claim' ? { seat: this.claimTile!.seat } : null,
      result: this.result, final: this.final,
    };
  }
}

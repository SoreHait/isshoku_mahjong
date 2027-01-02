// 前后端共用的类型与通信协议
import type { Suit } from './tiles.ts';

export const TIME_LIMITS = [[5, 20], [10, 40], [60, 0], [300, 0]] as const;

export interface RoomOptions {
  suit: Suit | 'alt';  // 纯索子、纯筒子，或逐局交替（首局随机）
  chip: boolean;       // 是否计 chip
  bustYakuman: boolean; // 击飞役满
  wareme: boolean;     // 割目
  time: number;        // TIME_LIMITS 的下标
}

export interface Meld {
  type: 'pon' | 'kan';
  kind: number;
  tiles: number[];     // 杠可多于 4 张（重复加杠）
  open: boolean;
  from: number | null; // 鸣牌来源座位
  called: number | null; // 鸣到的那张牌
}

export interface Discard { tile: number; tsumogiri: boolean; riichi: boolean; calledBy: number | null }

export interface Yaku {
  name: string;
  han: number;         // 普通役番数；役满时为 0
  yakuman: number;     // 役满倍数；普通役为 0
}

export interface WinResult {
  yaku: Yaku[];
  han: number;
  fu: number;
  yakuman: number;     // 役满牌型倍数合计
  oneHan: boolean;     // 一番门清牌 → 役满点数
  bust: boolean;       // 含击飞规则役满
  paoMult: { sangen: number; sushi: number };
  chips: number;       // 每个付者的枚数（自摸时两家各付）
}

export interface WinView {
  seat: number;
  loser: number | null; // null = 自摸
  pao: number | null;
  closed: number[];    // 不含和牌张
  melds: Meld[];
  winTile: number;
  asKind: number | null; // 摸白当作高目时，代替的牌种
  flowers: number;
  riichi: boolean;
  result: WinResult;
  points: number;      // 牌型得点（不含本场与供托）
  title: string;       // 满贯、跳满……
}

export interface Bust { seat: number; by: number | null; payer: number }

export interface HandResult {
  type: 'win' | 'draw' | 'nagashi' | 'kyuushu';
  wins: WinView[];
  nagashi: number[];
  tenpai: number[];      // 流局听牌者
  hands: Record<number, number[]>; // 需要公开的手牌
  doraInd: number[];
  uraInd: number[];      // 有立直者和牌时才公开
  deltas: number[];
  chipDeltas: number[];
  points: number[];      // 结算后
  busts: Bust[];
  bustYakuman: boolean;  // 触发击飞役满
}

export interface FinalRow {
  seat: number; rank: number; points: number;
  base: number; uma: number; bust: number; chip: number; chips: number; total: number;
}

/** 听牌（牌种）。star 为可成八星阵的第 8 张；waits 为空时只听八星阵，不算一般听牌 */
export interface Tenpai { waits: number[]; star: number[]; furiten: boolean }

/** 当前可做的操作 */
export interface Options {
  discard?: number[];
  riichi?: number[];     // 可立直的打牌
  tenpai?: Record<number, Tenpai>; // 打出后能听牌的牌种 -> 打出后的听牌
  ankan?: number[];      // 牌种
  kakan?: number[];      // 副露下标
  tsumo?: true;
  kyuushu?: true;
  ron?: true;
  pon?: number[][];      // 可选的两张组合
  daiminkan?: true;
  pass?: true;
  stop?: true;           // 南三亲家第二名：可选择结束
  next?: true;           // 确认结算
}

export type Action =
  | { t: 'discard' | 'riichi'; tile: number }
  | { t: 'ankan'; kind: number }
  | { t: 'kakan'; meld: number }
  | { t: 'pon'; tiles: number[] }
  | { t: 'tsumo' | 'kyuushu' | 'ron' | 'daiminkan' | 'pass' | 'next' }
  | { t: 'stop'; stop: boolean };

export type GameEvent =
  | { t: 'deal' | 'dora' | 'result' | 'final' | 'choice' | 'sync' }
  | { t: 'draw' | 'flower' | 'fourFlowers' | 'riichi' | 'pon' | 'daiminkan' | 'ankan' | 'kakan' | 'tsumo' | 'ron' | 'kyuushu'; seat: number }
  | { t: 'discard'; seat: number; tile: number; tsumogiri: boolean };

export interface PlayerView {
  points: number;
  chips: number;
  hand: number[];        // 自己为真实牌；他人为 HIDDEN
  hasDrawn: boolean;     // 最后一张是否为刚摸的牌
  melds: Meld[];
  flowers: number[];
  discards: Discard[];
  riichi: boolean;
}

export interface GameView {
  me: number;
  suit: Suit;            // 本局花色
  round: number;         // 0..5 = 东一..南三
  dealer: number;
  honba: number;
  deposit: number;       // 往局留下的供托，不含本局各家面前的立直棒
  dice: [number, number];
  breakPos: number;      // 开门所在方位（0..3，3 为空座）
  wareme: number | null;
  drawn: number;         // 从牌山前端摸走的张数
  rinshan: number;       // 从牌山后端摸走的张数
  remaining: number;     // 剩余可摸张数
  dora: number[];        // 已翻开的指示牌
  turn: number;
  players: PlayerView[];
  tenpai: Tenpai | null; // 自己的听牌；刚摸的牌不计入
  options: Options;
  lastDiscard: { seat: number } | null;
  result: HandResult | null;
  final: FinalRow[] | null;
}

export interface Clock { base: number; pool: number } // 毫秒，到达客户端时开始计

export interface Frame { ev: GameEvent; view: GameView }

export interface RoomView {
  code: string;
  options: RoomOptions;
  players: { name: string; online: boolean; host: boolean; me: boolean; score: number }[]; // score 为跨局累计
  playing: boolean;
}

export type ClientMsg =
  | { t: 'hello'; uid: string; name: string }
  | { t: 'create' }
  | { t: 'join'; code: string }
  | { t: 'leave' | 'start' | 'resetScores' }
  | { t: 'options'; options: RoomOptions }
  | { t: 'act'; id: number; action: Action }
  | { t: 'ping'; at: number }; // 探测延迟；at 为客户端时刻，由服务器原样送回

export type ServerMsg =
  | { t: 'lobby' }
  | { t: 'room'; room: RoomView }
  | { t: 'frames'; frames: Frame[]; names: string[]; online: boolean[]; scores: number[]; decision: number; clock: Clock | null }
  | { t: 'error'; message: string }
  | { t: 'pong'; at: number; online: number }; // online 为全站在线人数

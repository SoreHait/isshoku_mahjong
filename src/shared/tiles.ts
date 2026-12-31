// 牌的编码。
// kind（牌种）: 0=一万 1=九万 2..10=花色1..9 11..14=东南西北 15=白 16=发 17=中 18=花
// tile（实体牌）: 0..111 的编号，每个编号对应固定牌种；HIDDEN 表示看不到的牌

export const M1 = 0, M9 = 1, S1 = 2, S9 = 10;
export const EAST = 11, SOUTH = 12, WEST = 13, NORTH = 14;
export const HAKU = 15, HATSU = 16, CHUN = 17, FLOWER = 18;
export const KINDS = 18; // 可用于组成手牌的牌种数（不含花）
export const TILE_COUNT = 112;
export const HIDDEN = -1;

export type Suit = 's' | 'p';

export const suitKind = (n: number) => S1 + n - 1;
export const isSuit = (k: number) => k >= S1 && k <= S9;
export const suitNum = (k: number) => k - S1 + 1;
export const isHonor = (k: number) => k >= EAST && k <= CHUN;
export const isTerminal = (k: number) => k === M1 || k === M9 || k === S1 || k === S9;
export const isYaochu = (k: number) => isTerminal(k) || isHonor(k);
export const copies = (k: number) => (isSuit(k) ? 8 : 4);

const FIRST: number[] = [];
const KIND_OF: number[] = [];
for (let k = 0; k <= FLOWER; k++) {
  FIRST.push(KIND_OF.length);
  for (let i = 0; i < copies(k); i++) KIND_OF.push(k);
}

export const kindOf = (tile: number) => KIND_OF[tile];
export const firstTile = (kind: number) => FIRST[kind];
const RED0 = FIRST[suitKind(5)];
export const isRed = (tile: number) => tile === RED0 || tile === RED0 + 1;

/** 指示牌 -> 宝牌。花作指示牌时花本身成为宝牌。 */
export function doraOf(indicator: number): number {
  if (indicator === M1) return M9;
  if (indicator === M9) return M1;
  if (isSuit(indicator)) return indicator === S9 ? S1 : indicator + 1;
  if (indicator === NORTH) return EAST;
  if (indicator === CHUN) return HAKU;
  if (indicator === FLOWER) return FLOWER;
  return indicator + 1;
}

export function countKinds(tiles: readonly number[]): number[] {
  const c = new Array<number>(KINDS + 1).fill(0);
  for (const t of tiles) c[kindOf(t)]++;
  return c;
}

/** 理牌：牌种顺序，同种时赤牌在前 */
export const sortTiles = (tiles: readonly number[]) => [...tiles].sort((a, b) => a - b);

const HONOR_NAMES = ['东', '南', '西', '北', '白', '发', '中', '花'];
export function kindName(k: number, suit: Suit): string {
  if (k === M1) return '一万';
  if (k === M9) return '九万';
  if (isSuit(k)) return '一二三四五六七八九'[suitNum(k) - 1] + (suit === 's' ? '索' : '筒');
  return HONOR_NAMES[k - EAST];
}

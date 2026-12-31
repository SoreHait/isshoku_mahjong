// 牌面图片
import { FLOWER, isRed, isSuit, kindOf, suitNum, type Suit } from '../shared/tiles.ts';

const NAMED = ['Man1', 'Man9', '', '', '', '', '', '', '', '', '', 'Ton', 'Nan', 'Shaa', 'Pei', 'Haku', 'Hatsu', 'Chun', 'Flower'];

export function faceName(tile: number, suit: Suit): string {
  const k = kindOf(tile);
  if (!isSuit(k)) return NAMED[k];
  return `${suit === 's' ? 'Sou' : 'Pin'}${suitNum(k)}${isRed(tile) ? '-Dora' : ''}`;
}
export const faceUrl = (tile: number, suit: Suit) => `/tiles/${faceName(tile, suit)}.svg`;

/** 该花色会用到的全部牌面 */
export function allFaces(suit: Suit): string[] {
  const names = new Set<string>();
  for (let t = 0; t < 112; t++) names.add(faceName(t, suit));
  return [...names];
}
export const isFlower = (tile: number) => kindOf(tile) === FLOWER;

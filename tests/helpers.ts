import { firstTile, copies, suitKind, TILE_COUNT, FLOWER } from '../src/shared/tiles.ts';
import type { Meld, RoomOptions } from '../src/shared/types.ts';
import type { Deal } from '../src/server/game.ts';

const HONORS: Record<string, number> = { E: 11, S: 12, W: 13, N: 14, P: 15, F: 16, C: 17, H: 18 };

/** "19m 123s EESSW"：数字需带 m/s，字母为字牌（P白 F发 C中 H花） */
export function kinds(text: string): number[] {
  const out: number[] = [];
  let nums: number[] = [];
  for (const ch of text) {
    if (ch >= '1' && ch <= '9') nums.push(+ch);
    else if (ch === 'm') { out.push(...nums.map((n) => (n === 1 ? 0 : 1))); nums = []; }
    else if (ch === 's') { out.push(...nums.map(suitKind)); nums = []; }
    else if (HONORS[ch] !== undefined) out.push(HONORS[ch]);
  }
  return out;
}

/** 从一副牌中依次取牌，优先非赤 */
export class Deck {
  used = new Set<number>();
  take(kind: number): number {
    for (let i = copies(kind) - 1; i >= 0; i--) {
      const t = firstTile(kind) + i;
      if (!this.used.has(t)) { this.used.add(t); return t; }
    }
    throw new Error(`牌不够: ${kind}`);
  }
  tiles(text: string): number[] { return kinds(text).map((k) => this.take(k)); }
  meld(text: string, open = true, from: number | null = open ? 1 : null): Meld {
    const tiles = this.tiles(text);
    return { type: tiles.length > 3 ? 'kan' : 'pon', kind: kinds(text)[0], tiles, open, from, called: open ? tiles[0] : null };
  }
}

export const OPTS: RoomOptions = { suit: 's', chip: true, bustYakuman: false, wareme: false, time: 0 };

/** 构造牌山（座位 0 为亲）：hands 各 13 张，draws 依次摸到，rinshan 依次为岭上牌，dora 为各指示牌 */
export function rig(o: { hands: [string, string, string]; draws?: string; rinshan?: string; dora?: string; ura?: string; dice?: [number, number] }): () => Deal {
  return () => {
    const deck = new Deck();
    const wall = new Array<number>(TILE_COUNT).fill(-1);
    const hands = o.hands.map((h) => deck.tiles(h));
    hands.forEach((h) => { if (h.length !== 13) throw new Error(`手牌 ${h.length} 张`); });
    let at = 0;
    const pos = [0, 0, 0];
    for (const n of [4, 4, 4, 1]) for (let s = 0; s < 3; s++) for (let j = 0; j < n; j++) wall[at++] = hands[s][pos[s]++];
    deck.tiles(o.draws ?? '').forEach((t) => { wall[at++] = t; });
    deck.tiles(o.rinshan ?? '').forEach((t, i) => { wall[TILE_COUNT - 2 - 2 * Math.floor(i / 2) + (i % 2)] = t; });
    deck.tiles(o.dora ?? '').forEach((t, i) => { wall[TILE_COUNT - 10 - 2 * i] = t; });
    deck.tiles(o.ura ?? '').forEach((t, i) => { wall[TILE_COUNT - 9 - 2 * i] = t; });
    // 其余位置：花放到死角（最早的空位在后段），避免干扰
    const rest = Array.from({ length: TILE_COUNT }, (_, i) => i).filter((t) => !deck.used.has(t));
    const flowers = rest.filter((t) => t >= firstTile(FLOWER));
    const others = rest.filter((t) => t < firstTile(FLOWER));
    for (let i = TILE_COUNT - 1; i >= 0; i--) if (wall[i] === -1) wall[i] = flowers.pop() ?? others.pop()!;
    return { wall, dice: o.dice ?? [1, 2] };
  };
}

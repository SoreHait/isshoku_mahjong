// 点数表。没有百点：满贯以下全部切上到千点。
import type { WinResult } from '../shared/types.ts';

type Value = Pick<WinResult, 'han' | 'fu' | 'yakuman' | 'oneHan'>;
interface Row { title: string; ron: [child: number, dealer: number]; child: number; dealer: number }
// child / dealer = 闲家自摸时闲家、亲家各付；亲家自摸时每家付 dealer

const ceil1000 = (n: number) => Math.ceil(n / 1000) * 1000;

function rowOf(v: Value): Row {
  if (v.yakuman || v.oneHan) {
    const m = v.yakuman || 1;
    const title = v.oneHan ? '一番役满' : m === 1 ? '役满' : `${'一二三四五六七八九'[m - 1] ?? m}倍役满`;
    return { title, ron: [32000 * m, 48000 * m], child: 10000 * m, dealer: 20000 * m };
  }
  if (v.han >= 13) { // 累计役满：13、14 番为役满，之后每 2 番再加一档
    const k = Math.floor((v.han - 13) / 2);
    return { title: '累计役满', ron: [32000 + 8000 * k, 48000 + 8000 * k], child: 10000 + 3000 * k, dealer: 20000 + 5000 * k };
  }
  if (v.han >= 11) return { title: '三倍满', ron: [24000, 36000], child: 7000, dealer: 13000 };
  if (v.han >= 8) return { title: '倍满', ron: [16000, 24000], child: 5000, dealer: 9000 };
  if (v.han >= 6) return { title: '跳满', ron: [12000, 18000], child: 4000, dealer: 7000 };
  const base = v.fu * 2 ** (v.han + 2);
  if (v.han === 5 || base >= 1920) return { title: '满贯', ron: [8000, 12000], child: 3000, dealer: 5000 }; // 切上满贯
  // 无自摸损：北家应付份由两家平摊。亲家自摸每家 2+1 份在 tsumoPoints 中处理
  return { title: '', ron: [ceil1000(base * 4), ceil1000(base * 6)], child: ceil1000(base * 1.5), dealer: ceil1000(base * 2.5) };
}

export const titleOf = (v: Value) => rowOf(v).title;
export const ronPoints = (v: Value, dealer: boolean) => rowOf(v).ron[dealer ? 1 : 0];

/** 自摸时某一家应付的点数 */
export function tsumoPoints(v: Value, winnerIsDealer: boolean, payerIsDealer: boolean): number {
  const row = rowOf(v);
  if (winnerIsDealer && !row.title) return ceil1000(v.fu * 2 ** (v.han + 2) * 3);
  return winnerIsDealer || payerIsDealer ? row.dealer : row.child;
}

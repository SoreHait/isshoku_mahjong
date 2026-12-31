// 每个事件的动画时长（毫秒）。客户端据此播放，服务端据此把动画时间排除在思考时间之外。
import type { GameEvent } from './types.ts';

const MS: Record<GameEvent['t'], number> = {
  deal: 1900, draw: 260, flower: 520, fourFlowers: 1600, discard: 340,
  riichi: 950, pon: 800, daiminkan: 800, ankan: 800, kakan: 800, dora: 450,
  tsumo: 1500, ron: 1500, kyuushu: 1200, result: 0, choice: 0, final: 0, sync: 0,
};
export const frameMs = (ev: GameEvent) => MS[ev.t];

import type { Suit } from '../shared/tiles.ts';
import { kindName, kindOf, isRed } from '../shared/tiles.ts';
import { faceUrl } from './art.ts';

type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

/** 创建元素。on* 为事件，其余 true/字符串为属性 */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'style') el.style.cssText = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...children.filter((c): c is Node | string => !!c || c === ''));
  return el;
}

export const tileName = (t: number, suit: Suit) => (isRed(t) ? '赤' : '') + kindName(kindOf(t), suit);

export function tileImg(t: number, suit: Suit, cls = ''): HTMLElement {
  return h('span', { class: `tile ${cls}` }, h('img', { src: faceUrl(t, suit), alt: tileName(t, suit), draggable: 'false' }));
}
export const tileBack = () => h('span', { class: 'tile back' });

export const num = (n: number) => n.toLocaleString('en-US').replace('-', '−');
export const signed = (n: number, digits = 0) =>
  (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: digits });

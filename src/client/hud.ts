// 对局中的 2D 界面：手牌、名牌、操作按钮、鸣牌文字、计时
import { copies, firstTile, kindOf } from '../shared/tiles.ts';
import type { Action, Clock, GameEvent, GameView, Options, Tenpai } from '../shared/types.ts';
import { h, num, tileImg, tileName } from './dom.ts';
import { finalResult, handResult } from './result.ts';
import type { TableScene } from './scene.ts';

const CALLS: Partial<Record<GameEvent['t'], string>> = {
  riichi: '立直', pon: '碰', daiminkan: '杠', ankan: '杠', kakan: '杠', tsumo: '自摸', ron: '荣', kyuushu: '九种九牌', flower: '花',
};

export class Hud {
  private readonly root = document.getElementById('game')!;
  private readonly plates = h('div', { class: 'plates' });
  private readonly calls = h('div', { class: 'calls' });
  private readonly hand = h('div', { class: 'hand', role: 'group', 'aria-label': '手牌' });
  private readonly status = h('button', { type: 'button', class: 'status', onclick: () => { if (this.touch) this.pick(this.status); } });
  private readonly actions = h('div', { class: 'actions' });
  private readonly clock = h('div', { class: 'clock' });
  private readonly sheet = h('div', { class: 'sheets' });
  private readonly scene: TableScene;
  private readonly act: (a: Action) => void;
  private readonly close: () => void;
  private view: GameView | null = null;
  private names: string[] = [];
  private scores: number[] = []; // 跨局累计
  private riichiMode = false;
  private touch = false; // 最近一次按下是否为触屏
  private deadline: { at: number; pool: number } | null = null;

  constructor(scene: TableScene, act: (a: Action) => void, close: () => void) {
    this.scene = scene;
    this.act = (a) => { this.setOptions({}, null); act(a); };
    this.close = close;
    this.root.append(this.plates, this.calls, this.actions, this.clock, this.status, this.hand, this.sheet);
    document.addEventListener('pointerdown', (e) => {
      this.touch = e.pointerType === 'touch';
      if (!(e.target as Element).closest('.hand button, .status')) this.pick(null);
    });
    setInterval(() => this.tickClock(), 100);
  }

  setPlayers(names: string[], online: boolean[], scores: number[]): void {
    this.scores = scores;
    this.names = names.map((n, i) => (online[i] ? n : `${n}（离线）`));
    if (this.view) this.drawPlates();
  }

  show(v: GameView, ev: GameEvent): void {
    this.view = v;
    this.deadline = null;
    this.riichiMode = false;
    this.drawPlates();
    this.drawHand({}, ev.t === 'draw' && ev.seat === v.me, ev.t === 'deal');
    this.actions.replaceChildren();
    if (ev.t !== 'sync') this.sheet.replaceChildren();
    if (ev.t === 'result') this.sheet.replaceChildren(handResult(v, this.names, () => this.act({ t: 'next' })));
    if (ev.t === 'final') this.sheet.replaceChildren(finalResult(v, this.names, this.scores, this.close));
    // 重连时直接恢复结算画面
    if (ev.t === 'sync' && v.result && v.options.next && !this.sheet.childElementCount) {
      this.sheet.replaceChildren(handResult(v, this.names, () => this.act({ t: 'next' })));
    }
    this.splash(ev);
  }

  /** 动画结束后才开放操作并开始计时 */
  setOptions(o: Options, clock: Clock | null): void {
    this.riichiMode = false;
    this.deadline = clock && Object.keys(o).length ? { at: performance.now() + clock.base, pool: clock.pool } : null;
    this.tickClock();
    if (!this.view) return;
    this.drawHand(o);
    this.drawActions(o);
  }

  private drawPlates(): void {
    const v = this.view!;
    this.plates.replaceChildren(...v.players.map((p, seat) => {
      const dir = (seat - v.me + 4) % 4;
      const tags = [
        seat === 0 && h('i', { class: 'gold' }, '起家'), seat === v.wareme && h('i', { class: 'red' }, '割目'),
      ];
      return h('div', { class: `plate d${dir}${seat === v.turn && !v.result ? ' active' : ''}` },
        h('span', { class: 'who' }, this.names[seat] ?? ''),
        h('span', { class: 'chips' }, `chip ${num(p.chips)}`), ...tags);
    }));
  }

  /** 触屏没有悬停：点一次牌或标签相当于悬停 */
  private pick(el: Element | null): void {
    this.root.querySelector('.picked')?.classList.remove('picked');
    el?.classList.add('picked');
  }

  /** 听牌悬浮窗：每种听牌与未现出的张数，并标出可成八星阵的牌 */
  private waitsTip({ waits, star }: Tenpai, furiten: boolean): HTMLElement {
    const v = this.view!;
    // 被鸣走的牌同时在牌河与副露中，按编号去重
    const seen = [...new Set([
      ...v.dora, ...v.players[v.me].hand,
      ...v.players.flatMap((p) => [...p.discards.map((d) => d.tile), ...p.melds.flatMap((m) => m.tiles)]),
    ])].map(kindOf);
    return h('span', { class: 'tip' }, furiten && h('i', { class: 'mark red' }, '振听'), ...[...new Set([...waits, ...star])].sort((a, b) => a - b).map((k) => {
      const left = copies(k) - seen.filter((x) => x === k).length;
      return h('span', { class: left ? '' : 'none' }, tileImg(firstTile(k) + 3, v.suit), `${left} 张`,
        star.includes(k) && h('i', { class: 'mark black' }, '八星阵'));
    }));
  }

  private drawStatus(o: Options): void {
    const v = this.view!;
    const me = v.players[v.me];
    const cutting = me.hand.length % 3 === 2 && !me.riichi;
    if (cutting && !o.discard) return; // 摸牌动画中、等待服务器时保持原标签
    const cuts = Object.entries(o.tenpai ?? {});
    const can = cutting && cuts.some(([, x]) => x.waits.length);
    // 待打牌而只有八星阵可等时，取不拆掉它的打法
    const t = can ? null : cutting ? cuts.find(([k, x]) => !x.star.includes(+k))?.[1] : v.tenpai;
    const starOnly = !!t && !t.waits.length;
    const [text, cls] = can ? ['可听', 'gold'] : !t ? ['', ''] : starOnly ? ['八星阵', 'black'] : t.furiten ? ['振听', 'red'] : ['听牌', 'green'];
    this.status.hidden = !text;
    this.status.disabled = !t;
    if (!t) this.status.classList.remove('picked');
    this.status.replaceChildren(h('i', { class: `mark ${cls}` }, text), ...(t ? [this.waitsTip(t, starOnly && t.furiten)] : []));
  }

  private drawHand(o: Options, drew = false, dealt = false): void {
    this.drawStatus(o);
    const v = this.view!;
    const me = v.players[v.me];
    const allowed = this.riichiMode ? o.riichi! : o.discard;
    this.hand.replaceChildren(...me.hand.map((t, i) => {
      const last = me.hasDrawn && i === me.hand.length - 1;
      const can = !!allowed?.includes(t);
      const tenpai = o.tenpai?.[kindOf(t)];
      const b = h('button', {
        type: 'button', 'aria-label': `打 ${tileName(t, v.suit)}`, 'aria-disabled': String(!can), 'data-tile': t,
        class: `${last ? 'drawn' : ''} ${last && drew ? 'in' : ''} ${dealt ? 'dealt' : ''} ${allowed && !can && !me.riichi ? (tenpai?.waits.length ? 'furiten' : 'dim') : ''}`,
        style: `--i:${i}`,
        onclick: () => {
          if (this.touch && !b.classList.contains('picked')) { this.pick(b); return; }
          if (can) this.act({ t: this.riichiMode ? 'riichi' : 'discard', tile: t });
        },
      }, tileImg(t, v.suit), tenpai && this.waitsTip(tenpai, tenpai.furiten));
      return b;
    }));
  }

  private drawActions(o: Options): void {
    const v = this.view!;
    const list: HTMLElement[] = [];
    const add = (label: string, cls: string, onclick: () => void) => {
      list.push(h('button', { type: 'button', class: `call ${cls}`, style: `--i:${list.length}`, onclick }, h('span', {}, label)));
    };
    const pickOr = <T>(items: T[], tiles: (x: T) => number[], go: (x: T) => void) => () => {
      if (items.length === 1) { go(items[0]); return; }
      this.actions.replaceChildren(
        h('div', { class: 'choices' }, ...items.map((x) =>
          h('button', { type: 'button', onclick: () => go(x) }, ...tiles(x).map((t) => tileImg(t, v.suit))))),
        h('button', { type: 'button', class: 'call skip', onclick: () => this.drawActions(o) }, h('span', {}, '返回')));
    };
    if (o.tsumo) add('自摸', 'win', () => this.act({ t: 'tsumo' }));
    if (o.ron) add('荣', 'win', () => this.act({ t: 'ron' }));
    if (o.riichi) {
      add('立直', 'riichi', () => {
        this.riichiMode = true;
        this.drawHand(o);
        this.actions.replaceChildren(h('button', { type: 'button', class: 'call skip', onclick: () => {
          this.riichiMode = false; this.drawHand(o); this.drawActions(o);
        } }, h('span', {}, '取消')));
      });
    }
    const kans = [
      ...(o.ankan ?? []).map((kind) => ({ tile: firstTile(kind) + 3, action: { t: 'ankan', kind } as Action })),
      ...(o.kakan ?? []).map((meld) => ({ tile: firstTile(v.players[v.me].melds[meld].kind) + 3, action: { t: 'kakan', meld } as Action })),
    ];
    if (kans.length) add('杠', 'kan', pickOr(kans, (k) => [k.tile], (k) => this.act(k.action)));
    if (kans.length && o.discard && v.players[v.me].riichi) add('摸切', 'skip', () => this.act({ t: 'discard', tile: o.discard![0] }));
    if (o.daiminkan) add('杠', 'kan', () => this.act({ t: 'daiminkan' }));
    if (o.pon) add('碰', 'pon', pickOr(o.pon, (p) => p, (tiles) => this.act({ t: 'pon', tiles })));
    if (o.kyuushu) add('九种九牌', 'skip', () => this.act({ t: 'kyuushu' }));
    if (o.stop) {
      add('继续连庄', 'riichi', () => this.act({ t: 'stop', stop: false }));
      add('结束对局', 'skip', () => this.act({ t: 'stop', stop: true }));
    }
    if (o.pass) add('跳过', 'skip', () => this.act({ t: 'pass' }));
    this.actions.replaceChildren(...list);
  }

  private tickClock(): void {
    if (!this.deadline) { this.clock.replaceChildren(); return; }
    const left = (this.deadline.at - performance.now()) / 1000;
    const pool = this.deadline.pool / 1000;
    const base = Math.max(0, Math.ceil(left));
    const rest = Math.max(0, Math.ceil(left < 0 ? pool + left : pool));
    const text = [base > 0 && String(base), rest > 0 && String(rest)].filter(Boolean).join(' + ') || '0';
    this.clock.textContent = text;
    this.clock.classList.toggle('urgent', base + rest <= 5);
  }

  private splash(ev: GameEvent): void {
    const v = this.view!;
    if (ev.t === 'fourFlowers') {
      this.popup((ev.seat - v.me + 4) % 4, '四花', 'flower', '两家各付 5 枚 chip');
      return;
    }
    const text = CALLS[ev.t];
    if (!text || !('seat' in ev)) return;
    this.popup((ev.seat - v.me + 4) % 4, text, ev.t);
  }

  private popup(dir: number, text: string, cls: string, note = ''): void {
    const at = this.scene.screenPos(dir, 5.6);
    const el = h('div', { class: `splash ${cls}`, style: `left:${at.x}px;top:${at.y}px` },
      h('i', {}), h('strong', {}, text), note && h('small', {}, note));
    this.calls.append(el);
    setTimeout(() => el.remove(), 1500);
  }
}

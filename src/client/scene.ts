// 平面俯视的牌桌（three.js 正交投影）：牌山、牌河、副露、他家手牌
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { HIDDEN, TILE_COUNT, isRed, type Suit } from '../shared/tiles.ts';
import type { GameEvent, GameView, Meld } from '../shared/types.ts';
import { allFaces, faceName } from './art.ts';
import { signed } from './dom.ts';

const W = 1, H = 1.36, D = 0.74;  // 牌的宽、高、厚
const STEP = 1.03;
// 从中心向外依次为：牌河（每行 6 张，共 3 行）、牌山、手牌与副露
const RIVER_Z = 3.9, WALL_Z = 8.4, ROW_Z = 10.6;
const RIVER_ROWS = 3;
const ROW_RIGHT = ROW_Z + H / 2;       // 每家的右端占用桌角：花在最右，其左为副露
const LABEL_Z = ROW_Z - H / 2 - 0.36;  // +N、×N 标注，位于牌的上方（靠桌心一侧）
const INFO_Z = 5.2;                    // 供托，位于空座的牌河区中央
const HALF = 11.45;                    // 桌面内容的半宽
const CLOTH = 200;                     // 桌布边长
const SHEAR = 0.25;                    // 正交俯视下，高度在画面上的偏移，用来看出牌的厚度与层数
const STACKS = 14;

export const THEMES: Record<Suit, { felt: string; back: string; panel: string }> = {
  s: { felt: '#2b7a5f', back: '#e39a2d', panel: '#0d2a24' },
  p: { felt: '#33619a', back: '#c9414f', panel: '#0f1d38' },
};

interface Pose { pos: THREE.Vector3; quat: THREE.Quaternion }
interface Item { pose: Pose; face: number; from?: Pose; delay?: number; lift?: number }
interface Live { mesh: THREE.Group; face: THREE.Mesh; tile: number; from: Pose; to: Pose; t0: number; ms: number; lift: number }

const FACE_UP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const FACE_DOWN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
const UPRIGHT = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0);

/** 把某一方位（0 自己，1 右，2 对面，3 左）的局部坐标转为世界坐标 */
function pose(dir: number, x: number, y: number, z: number, q: THREE.Quaternion, turn = 0): Pose {
  const r = new THREE.Quaternion().setFromAxisAngle(Y, dir * Math.PI / 2);
  const quat = r.clone().multiply(new THREE.Quaternion().setFromAxisAngle(Y, turn)).multiply(q);
  return { pos: new THREE.Vector3(x, y, z).applyQuaternion(r), quat };
}

const GAP = 0.25;
interface MeldTile { tile: number; x: number; z: number; side: boolean; down: boolean }
interface MeldLayout { tiles: MeldTile[]; width: number; extra: number; labelX: number }

/**
 * 副露的摆法。鸣来的牌横置，位置指向来源者（左家在左、对家在中、右家在右）。
 * 大明杠四张一排；碰后加杠叠放在横牌内侧；暗杠两端扣下。之后的重复加杠只标 +N，露出的牌优先显示赤牌。
 */
function layoutMeld(m: Meld, seat: number): MeldLayout {
  const extra = Math.max(0, m.tiles.length - 4);
  const redFirst = (tiles: number[]) => [...tiles].sort((a, b) => Number(isRed(b)) - Number(isRed(a)));
  if (!m.open) {
    const [a, b, c, e] = redFirst(m.tiles);
    const tiles = [c, a, b, e].map((tile, i) => ({ tile, x: STEP * (i + 0.5), z: 0, side: false, down: i === 0 || i === 3 }));
    return { tiles, width: STEP * 4, extra, labelX: STEP * 2 };
  }
  const called = m.called!;
  const fromPon = m.tiles.indexOf(called) === 2;
  const own = fromPon ? m.tiles.slice(0, 2) : redFirst(m.tiles.filter((t) => t !== called)).slice(0, 3);
  const added = fromPon ? redFirst(m.tiles.slice(3))[0] : undefined;
  const sideAt = [0, own.length, 1, 0][(m.from! - seat + 4) % 4];
  const order = [...own];
  order.splice(sideAt, 0, called);
  const sideW = H + 0.03, sideZ = (H - W) / 2;
  const tiles: MeldTile[] = [];
  let x = 0;
  order.forEach((tile, i) => {
    const side = i === sideAt;
    const w = side ? sideW : STEP;
    tiles.push({ tile, x: x + w / 2, z: side ? sideZ : 0, side, down: false });
    if (side && added !== undefined) tiles.push({ tile: added, x: x + w / 2, z: sideZ - STEP, side, down: false });
    x += w;
  });
  // 标注避开叠放的横牌
  const upright = tiles.filter((t) => !t.side);
  const beside = sideAt === 1 && fromPon ? upright.slice(0, 1) : upright;
  return { tiles, width: x, extra, labelX: beside.reduce((n, t) => n + t.x, 0) / beside.length };
}

/** 可平铺的斜纹布料：经纬线交错，每根线粗细、明暗略有不同 */
function clothTexture(): THREE.CanvasTexture {
  const size = 512, thread = 8, n = size / thread;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  const tone = () => Array.from({ length: n }, () => (Math.random() - 0.5) * 0.09);
  const warp = tone(), weft = tone();
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = Math.floor(x / thread), j = Math.floor(y / thread);
      const over = (i + j) % 4 < 2;                          // 二上二下斜纹
      const across = ((over ? x : y) % thread + 0.5) / thread; // 线的横截面
      const round = Math.sin(Math.PI * across);
      const v = (over ? 0.86 : 0.74) + round * 0.13 + (over ? warp[i] : weft[j]) + (Math.random() - 0.5) * 0.07;
      const k = (y * size + x) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = 255 * Math.min(1, v);
      img.data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(CLOTH / 8, CLOTH / 8);
  tex.anisotropy = 8;
  return tex;
}

export class TableScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera();
  private live = new Map<string, Live>();
  private faces = new Map<string, THREE.MeshStandardMaterial>();
  private bodyGeo = new RoundedBoxGeometry(W, H, D * 0.68, 3, 0.09).translate(0, 0, D * 0.16);
  private backGeo = new RoundedBoxGeometry(W, H, D * 0.5, 3, 0.09).translate(0, 0, -D * 0.25);
  private faceGeo = new THREE.PlaneGeometry(W * 0.86, H * 0.86).translate(0, 0, D / 2 + 0.004);
  private bodyMat = new THREE.MeshStandardMaterial({ color: '#f8f4e8', roughness: 0.32 });
  private backMat = new THREE.MeshStandardMaterial({ roughness: 0.38 });
  private feltMat = new THREE.MeshStandardMaterial({ roughness: 1, map: clothTexture() });
  private panel = document.createElement('canvas');
  private panelTex = new THREE.CanvasTexture(this.panel);
  private labels = new THREE.Group();
  private labelMats = new Map<string, THREE.MeshBasicMaterial>();
  private sticks: THREE.Mesh[] = [];
  private deposit = new THREE.Group(); // 供托的千点棒
  private marker: THREE.Mesh<THREE.ShapeGeometry, THREE.MeshBasicMaterial>; // 最后一张打出的牌的描边
  private waremeStrip: THREE.Mesh;
  private suit: Suit = 's';
  private view: GameView | null = null;
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  private readonly stage: HTMLElement;

  constructor(stage: HTMLElement, canvas: HTMLCanvasElement) {
    this.stage = stage;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene.add(new THREE.HemisphereLight('#ffffff', '#8a8f86', 1.75));
    const sun = new THREE.DirectionalLight('#fff3dc', 2.1);
    sun.position.set(-9, 26, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 60 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    this.scene.add(sun);

    const felt = new THREE.Mesh(new THREE.PlaneGeometry(CLOTH, CLOTH), this.feltMat);
    felt.rotation.x = -Math.PI / 2;
    felt.receiveShadow = true;
    this.scene.add(felt);
    this.panel.width = this.panel.height = 1024;
    this.panelTex.colorSpace = THREE.SRGBColorSpace;
    this.panelTex.anisotropy = 8;
    const top = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 5.5), new THREE.MeshBasicMaterial({ map: this.panelTex, transparent: true }));
    top.rotation.x = -Math.PI / 2;
    top.position.y = 0.01;
    this.scene.add(top);

    const stickMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 });
    const dotMat = new THREE.MeshBasicMaterial({ color: '#d8383a' });
    for (let d = 0; d < 4; d++) {
      const stick = new THREE.Mesh(new RoundedBoxGeometry(3.4, 0.16, 0.26, 2, 0.06), stickMat);
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.09, 20), dotMat);
      dot.rotation.x = -Math.PI / 2;
      dot.position.y = 0.085;
      stick.add(dot);
      const p = pose(d, 0, 0.09, 2.97, UPRIGHT);
      stick.position.copy(p.pos);
      stick.quaternion.copy(p.quat);
      stick.castShadow = true;
      stick.visible = false;
      this.sticks.push(stick);
      this.scene.add(stick);
    }
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.085, 24), dotMat);
    dot.rotation.x = -Math.PI / 2;
    dot.position.y = 0.085;
    this.deposit.add(new THREE.Mesh(new RoundedBoxGeometry(1.5, 0.16, 0.28, 2, 0.06), stickMat), dot);
    this.deposit.children[0].castShadow = true;
    this.deposit.rotation.y = Math.PI * 0.36;
    this.deposit.visible = false;
    this.scene.add(this.deposit);

    const frame = new THREE.Shape([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => new THREE.Vector2(x * (W / 2 + 0.03), y * (H / 2 + 0.03))));
    frame.holes.push(new THREE.Path([[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([x, y]) => new THREE.Vector2(x * (W / 2 - 0.07), y * (H / 2 - 0.07)))));
    this.marker = new THREE.Mesh(new THREE.ShapeGeometry(frame), new THREE.MeshBasicMaterial({ color: '#ff9d1c', transparent: true }));
    this.marker.visible = false;
    this.scene.add(this.marker);

    this.waremeStrip = new THREE.Mesh(new THREE.PlaneGeometry(15.4, 2.1), new THREE.MeshBasicMaterial({ color: '#d8383a', transparent: true, opacity: 0.75 }));
    this.waremeStrip.visible = false;
    this.scene.add(this.waremeStrip);

    this.scene.add(this.labels);
    new ResizeObserver(() => this.resize()).observe(stage);
    this.resize();
    this.setSuit('s');
    for (const n of new Set([...allFaces('s'), ...allFaces('p')])) {
      this.faces.set(n, new THREE.MeshStandardMaterial({ transparent: true, roughness: 0.4, visible: false }));
      void this.loadFace(n);
    }
    this.renderer.setAnimationLoop((t) => this.tick(t));
  }

  /** 切换花色主题 */
  setSuit(suit: Suit): void {
    this.suit = suit;
    const c = THEMES[suit];
    this.feltMat.color.set(c.felt);
    this.backMat.color.set(c.back);
  }

  private async loadFace(name: string): Promise<void> {
    const img = new Image();
    img.src = `/tiles/${name}.svg`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 384; c.height = 512;
    c.getContext('2d')!.drawImage(img, 0, 0, 384, 512);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const m = this.faces.get(name)!;
    m.map = tex;
    m.visible = true;
    m.needsUpdate = true;
  }

  private resize(): void {
    const w = this.stage.clientWidth, h = this.stage.clientHeight;
    this.renderer.setSize(w, h, false);
    // 纯平面俯视：桌面放在手牌上方的区域内居中，--u 为一个单位的像素数，供名牌定位
    const bottom = Math.min(w * 0.051, h * 0.086) * 1.72;
    const u = Math.min((h - bottom) / (HALF * 2), w / (HALF * 2));
    const centerY = (h - bottom) / 2;
    this.stage.style.setProperty('--u', `${u}px`);
    this.stage.style.setProperty('--table-y', `${centerY}px`);
    const cam = this.camera;
    cam.left = -w / 2 / u; cam.right = w / 2 / u;
    cam.top = centerY / u; cam.bottom = -(h - centerY) / u;
    cam.near = 1; cam.far = 100;
    cam.position.set(0, 50, 0);
    cam.rotation.set(-Math.PI / 2, 0, 0);
    cam.updateProjectionMatrix();
    // 画面 y = −z + SHEAR·高度
    cam.projectionMatrix.multiply(new THREE.Matrix4().set(1, 0, 0, 0, 0, 1, SHEAR, SHEAR * 50, 0, 0, 1, 0, 0, 0, 0, 1));
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    cam.updateMatrixWorld();
  }

  /** 世界坐标在屏幕上的位置，用于摆放名牌与鸣牌文字 */
  screenPos(dir: number, z: number, y = 0): { x: number; y: number } {
    const v = pose(dir, 0, y, z, UPRIGHT).pos.project(this.camera);
    return { x: (v.x + 1) / 2 * this.stage.clientWidth, y: (1 - v.y) / 2 * this.stage.clientHeight };
  }

  private dir(pos: number): number { return (pos - this.view!.me + 4) % 4; }

  /** 牌山中第 index 张（按摸牌顺序）所在的方位与栋 */
  private wallSlot(v: GameView, index: number): { dir: number; x: number } {
    // 从开门方位的右端数 dice 栋之后开始摸，向左（顺时针）前进
    const n = v.dice[0] + v.dice[1] + Math.floor(index / 2);
    const side = Math.floor(n / STACKS), r = n % STACKS;
    const pos = (v.breakPos - side + 8) % 4;
    return { dir: this.dir(pos), x: ((STACKS - 1) / 2 - r) * STEP };
  }

  private wallPose(v: GameView, index: number, faceUp = false): Pose {
    const { dir, x } = this.wallSlot(v, index);
    return pose(dir, x, index % 2 ? D / 2 : D * 1.5 + 0.01, WALL_Z, faceUp ? FACE_UP : FACE_DOWN);
  }

  update(v: GameView, ev: GameEvent): void {
    const prev = this.view;
    this.view = v;
    if (ev.t === 'deal') this.clear();
    const items = new Map<string, Item>();
    this.labels.clear();
    const dealing = ev.t === 'deal';

    // 牌山
    const gone = new Set<number>();
    for (let i = 0; i < v.rinshan; i++) gone.add(TILE_COUNT - 2 - 2 * Math.floor(i / 2) + (i % 2));
    for (let i = v.drawn; i < TILE_COUNT; i++) {
      if (gone.has(i)) continue;
      const di = (TILE_COUNT - 10 - i) / 2;
      const face = v.dora[di] ?? HIDDEN;
      const p = this.wallPose(v, i, face !== HIDDEN);
      items.set(`w${i}`, { pose: p, face, lift: face !== HIDDEN ? 1.6 : 0, ...(dealing && { delay: Math.floor(i / 2) * 11, from: { pos: p.pos.clone().setY(9), quat: p.quat } }) });
    }

    // 摸牌动画的起点
    let drawFrom: Pose | undefined;
    if (ev.t === 'draw' && prev) {
      const i = v.rinshan > prev.rinshan
        ? TILE_COUNT - 2 - 2 * Math.floor(prev.rinshan / 2) + (prev.rinshan % 2) : v.drawn - 1;
      drawFrom = this.wallPose(v, i);
    }

    v.players.forEach((p, seat) => {
      const d = this.dir(seat);
      // 一行内从左到右：手牌、副露、花
      const melds = p.melds.map((m) => layoutMeld(m, seat));
      const taken = melds.reduce((n, m) => n + m.width + GAP, p.flowers.length ? STEP + GAP : 0);
      const left = Math.min(-6.1 * STEP, ROW_RIGHT - taken - (p.hand.length + 0.5) * STEP + 0.5);
      const fromHand = d === 0 ? pose(0, 0, 1.2, 12.5, FACE_UP) : pose(d, left + p.hand.length * STEP, H / 2, ROW_Z, UPRIGHT);

      if (d !== 0) {
        const open = !!v.result?.hands[seat];
        p.hand.forEach((t, i) => {
          const x = left + i * STEP + (p.hasDrawn && i === p.hand.length - 1 ? 0.35 : 0);
          const to = open ? pose(d, x, D / 2, ROW_Z, FACE_UP) : pose(d, x, H / 2, ROW_Z, UPRIGHT);
          items.set(`h${seat}-${i}`, {
            pose: to, face: open ? t : HIDDEN, from: i === p.hand.length - 1 ? drawFrom : undefined, lift: drawFrom ? 1.5 : 0,
            ...(dealing && { delay: 900 + Math.floor(i / 4) * 170, from: { pos: to.pos.clone().setY(4), quat: to.quat } }),
          });
        });
      }

      // 牌河：每行 6 张，最后一行不再换行；被鸣走的牌不显示
      const river = p.discards.filter((x) => x.calledBy === null);
      let x = 0;
      const nextRiichi = p.discards.find((q, i) => q.calledBy === null && p.discards.slice(0, i + 1).some((r) => r.riichi));
      river.forEach((q, i) => {
        const row = Math.min(RIVER_ROWS - 1, Math.floor(i / 6));
        if (i === row * 6) x = -3 * STEP;
        const side = q === nextRiichi; // 立直宣言牌横置；若被鸣走则下一张横置
        const w = side ? H + 0.03 : STEP;
        items.set(`t${q.tile}`, {
          pose: pose(d, x + w / 2, D / 2, RIVER_Z + row * (H + 0.04), FACE_UP, side ? Math.PI / 2 : 0),
          face: q.tile, from: fromHand, lift: 1.2,
        });
        x += w;
      });

      let right = ROW_RIGHT;
      // 花叠在最右端，两张以上时标 ×N
      p.flowers.forEach((t, i) => {
        items.set(`t${t}`, { pose: pose(d, right - STEP / 2, D / 2 + i * 0.004, ROW_Z, FACE_UP), face: t, from: fromHand, lift: 1.5 });
      });
      if (p.flowers.length) {
        if (p.flowers.length > 1) this.label(`x${p.flowers.length}`, pose(d, right - STEP / 2, D, LABEL_Z, UPRIGHT).pos);
        right -= STEP + GAP;
      }
      for (const m of melds) {
        right -= m.width;
        for (const t of m.tiles) {
          items.set(`t${t.tile}`, {
            pose: pose(d, right + t.x, D / 2, ROW_Z + t.z, t.down ? FACE_DOWN : FACE_UP, t.side ? Math.PI / 2 : 0),
            face: t.tile, from: fromHand, lift: 1.2,
          });
        }
        if (m.extra) this.label(`+${m.extra}`, pose(d, right + m.labelX, D, LABEL_Z, UPRIGHT).pos);
        right -= GAP;
      }
      this.sticks[d].visible = p.riichi;
    });
    for (let d = 0; d < 4; d++) if (d === this.dir(3)) this.sticks[d].visible = false;
    // 供托：斜放的千点棒与 xN，在空座的牌河区内始终正对自己
    this.deposit.visible = v.deposit > 0;
    if (v.deposit) {
      const { pos } = pose(this.dir(3), 0, 0, INFO_Z, UPRIGHT);
      this.deposit.position.copy(pos).add(new THREE.Vector3(-0.5, 0.09, 0));
      this.label(`x${v.deposit}`, pos.add(new THREE.Vector3(0.45, 0, 0)), 1.2);
    }
    // 余牌数：在牌山的缺口处，紧跟下一张要摸的牌
    const next = this.wallSlot(v, v.drawn);
    this.label(String(v.remaining), pose(next.dir, next.x + 1.3 * STEP, D, WALL_Z, UPRIGHT).pos, 1.2, '#f8f4e8');

    this.apply(items);
    this.placeMarker(v);
    this.waremeStrip.visible = v.wareme !== null;
    if (v.wareme !== null) {
      const p = pose(this.dir(v.breakPos), 0, 0.01, WALL_Z, FACE_UP);
      this.waremeStrip.position.copy(p.pos);
      this.waremeStrip.quaternion.copy(p.quat);
    }
    this.drawPanel(v);
  }

  /** 文字始终正对玩家自己 */
  private label(text: string, pos: THREE.Vector3, size = 1, color = '#ffcf4a'): void {
    let mat = this.labelMats.get(text);
    if (!mat) {
      const c = document.createElement('canvas');
      c.width = 192; c.height = 128;
      const g = c.getContext('2d')!;
      g.font = '104px "Smiley Sans"';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.lineWidth = 20;
      g.strokeStyle = 'rgba(10,20,18,.85)';
      g.strokeText(text, 96, 68);
      g.fillStyle = color;
      g.fillText(text, 96, 68);
      const map = new THREE.CanvasTexture(c);
      map.colorSpace = THREE.SRGBColorSpace;
      mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthTest: false });
      this.labelMats.set(text, mat);
    }
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.2 * size, 0.8 * size), mat);
    mesh.position.copy(pos);
    mesh.quaternion.copy(FACE_UP);
    mesh.renderOrder = 1;
    this.labels.add(mesh);
  }

  private placeMarker(v: GameView): void {
    const last = v.lastDiscard && v.players[v.lastDiscard.seat].discards.at(-1);
    const at = last && last.calledBy === null ? this.live.get(`t${last.tile}`) : undefined;
    this.marker.visible = !!at;
    if (at) {
      this.marker.position.copy(at.to.pos).setY(D + 0.02);
      this.marker.quaternion.copy(at.to.quat);
    }
  }

  private apply(items: Map<string, Item>): void {
    const now = performance.now();
    for (const [key, l] of this.live) {
      if (items.has(key)) continue;
      this.scene.remove(l.mesh);
      this.live.delete(key);
    }
    for (const [key, it] of items) {
      let l = this.live.get(key);
      if (!l) {
        const mesh = this.makeTile();
        const from = it.from ?? it.pose;
        l = { mesh: mesh.group, face: mesh.face, tile: HIDDEN, from, to: from, t0: 0, ms: 0, lift: 0 };
        mesh.group.position.copy(from.pos);
        mesh.group.quaternion.copy(from.quat);
        this.live.set(key, l);
        this.scene.add(mesh.group);
      }
      if (l.tile !== it.face) {
        l.tile = it.face;
        l.face.visible = it.face !== HIDDEN;
        if (it.face !== HIDDEN) l.face.material = this.faces.get(faceName(it.face, this.suit))!;
      }
      if (l.to.pos.distanceToSquared(it.pose.pos) > 1e-6 || Math.abs(l.to.quat.dot(it.pose.quat)) < 0.9999) {
        l.from = { pos: l.mesh.position.clone(), quat: l.mesh.quaternion.clone() };
        l.to = it.pose;
        l.t0 = now + (this.still ? 0 : it.delay ?? 0);
        l.ms = this.still ? 0 : 260;
        l.lift = it.lift ?? 0;
        if (it.delay) l.mesh.visible = false;
      }
    }
  }

  private makeTile(): { group: THREE.Group; face: THREE.Mesh } {
    const group = new THREE.Group();
    const body = new THREE.Mesh(this.bodyGeo, this.bodyMat);
    const back = new THREE.Mesh(this.backGeo, this.backMat);
    const face = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(this.faceGeo, this.bodyMat);
    body.castShadow = body.receiveShadow = back.castShadow = back.receiveShadow = face.receiveShadow = true;
    face.visible = false;
    group.add(body, back, face);
    return { group, face };
  }

  clear(): void {
    for (const l of this.live.values()) this.scene.remove(l.mesh);
    this.live.clear();
    this.labels.clear();
    this.marker.visible = this.waremeStrip.visible = false;
    for (const s of [...this.sticks, this.deposit]) s.visible = false;
  }

  private tick(now: number): void {
    for (const l of this.live.values()) {
      if (l.t0 < 0) continue;
      const raw = l.ms ? (now - l.t0) / l.ms : 1;
      if (raw < 0) continue;
      l.mesh.visible = true;
      const t = Math.min(1, raw);
      const e = 1 - (1 - t) ** 3;
      l.mesh.position.lerpVectors(l.from.pos, l.to.pos, e);
      l.mesh.position.y += Math.sin(Math.PI * e) * l.lift;
      l.mesh.quaternion.slerpQuaternions(l.from.quat, l.to.quat, e);
      if (t === 1) l.t0 = -1;
    }
    if (this.marker.visible && !this.still) {
      this.marker.material.opacity = 0.65 + Math.sin(now / 220) * 0.35;
    }
    this.renderer.render(this.scene, this.camera);
  }

  /** 中央面板：场次、本场，各家自风、点数与相对自己的点差 */
  private drawPanel(v: GameView): void {
    const g = this.panel.getContext('2d')!;
    const c = THEMES[this.suit];
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, 1024, 1024);
    g.save();
    g.beginPath(); g.roundRect(0, 0, 1024, 1024, 64); g.clip();
    g.fillStyle = c.panel;
    g.fillRect(0, 0, 1024, 1024);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    v.players.forEach((p, seat) => {
      const dir = this.dir(seat);
      const active = seat === v.turn && !v.result && !v.final;
      g.setTransform(1, 0, 0, 1, 512, 512);
      g.rotate(-dir * Math.PI / 2);
      if (active || p.riichi) {
        const rgb = active ? '255,207,74' : '216,56,58';
        const grad = g.createLinearGradient(0, 512, 0, 300);
        grad.addColorStop(0, `rgba(${rgb},.75)`);
        grad.addColorStop(1, `rgba(${rgb},0)`);
        g.fillStyle = grad;
        g.beginPath(); g.moveTo(-512, 512); g.lineTo(512, 512); g.lineTo(300, 300); g.lineTo(-300, 300); g.fill();
      }
      // 对家的文字转正，便于自己阅读；自风仍在其视角的左边
      const k = dir === 2 ? -1 : 1;
      if (k < 0) g.rotate(Math.PI);
      const wind = '东南西'[(seat - v.dealer + 3) % 3];
      g.fillStyle = seat === v.dealer ? '#ff6b57' : '#f8f4e8';
      g.font = '104px "Smiley Sans"';
      g.fillText(wind, k * -330, k * 418);
      g.fillStyle = '#f8f4e8';
      g.font = '600 128px "Barlow Condensed"';
      g.fillText(String(p.points), k * 20, k * 424);
      if (dir !== 0) {
        const diff = p.points - v.players[v.me].points;
        g.fillStyle = diff > 0 ? '#ff7d6b' : diff < 0 ? '#6fdc8c' : 'rgba(248,244,232,.7)';
        g.font = '600 92px "Barlow Condensed"';
        g.fillText(signed(diff).replaceAll(',', ''), k * 20, k * 314);
      }
    });
    g.setTransform(1, 0, 0, 1, 512, 512);
    g.fillStyle = 'rgba(255,255,255,.07)';
    g.beginPath(); g.roundRect(-250, -250, 500, 500, 40); g.fill();
    g.fillStyle = '#ffcf4a';
    g.font = '150px "Smiley Sans"';
    g.fillText(`${v.round < 3 ? '东' : '南'}${'一二三'[v.round % 3]}局`, 0, -50);
    g.fillStyle = '#f8f4e8';
    g.font = '600 92px "Barlow Condensed", "Smiley Sans"';
    g.fillText(`${v.honba} 本场`, 0, 90);
    g.restore();
    this.panelTex.needsUpdate = true;
  }
}

import type { Icon } from './brain';
import { memo, random, sign, tex, tint, type Box, type Tex } from './voxel';

export const DEPTH = 80; // units from the house fronts to the edge of the player
export const HEIGHT = 88; // units the whole picture is tall
export interface Point { x: number; y: number; z: number }
export interface Bulb extends Point { c: string; n: number }

const LIGHTS = ['#ff5346', '#ffb938', '#45cf7c', '#58b0ff', '#fff0cf'];
// Sizes are in units; houses, trees and wood are painted two pixels to the unit.
const plain = (c: string, w = 8, h = 8, rough = 0.07) => tex(w * 2, h * 2, c, rough);
const snow = plain('#eef4fa', 12, 8, 0.03);
const plank = tex(6, 13, (x, y) => (x % 2 ? '#a3323a' : '#8f2a32'));
const wood = tex(16, 16, (x, y) => (y % 8 > 5 ? '#5d3b22' : y % 8 === 0 ? '#95663c' : (x * 3 + (y >> 3) * 7) % 11 < 2 ? '#6f4628' : '#80532f'));

/** Where a point of something turned by `yaw` ends up, in units around its foot. */
export const turned = (x: number, y: number, z: number, yaw: number): Point => ({ x: x * Math.cos(yaw) + z * Math.sin(yaw), y, z: -x * Math.sin(yaw) + z * Math.cos(yaw) });

export interface House { w: number; boxes: Box[]; bulbs: Point[]; windows: Point[]; door: Point; clock?: Point; smoke?: Point; yaw: number }

/** A house of its own: walls, windows with panes, a wreath on the door, a stepped roof under snow. */
export const house = memo((seed: number): House => {
  const r = random(seed * 131 + 5);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const kind = pick(['timber', 'planks', 'brick', 'stone', 'timber', 'shop', 'shop']);
  const w = 30 + Math.floor(r() * 5) * 4;
  const h = kind === 'shop' ? 27 : 24 + Math.floor(r() * 3) * 3;
  const d = 22;
  const wall = { timber: '#e3d3b4', planks: pick(['#9a4a38', '#4d7a8a', '#6d7f56', '#b88a4a']), brick: '#97503f', stone: '#8d929c', shop: pick(['#2f6f58', '#8c2f3a', '#35558c', '#7d5a86']) }[kind]!;
  const beam = '#5a3922';
  const door = Math.floor(w / 2) - 3 + pick([-8, 0, 8]) * (w > 34 ? 1 : 0);
  const panes: { x: number; y: number; w: number; h: number }[] = [];
  const low = h - 14;
  if (kind === 'shop') panes.push({ x: 3, y: h - 13, w: door - 5, h: 8 }, { x: door + 8, y: h - 13, w: w - door - 11, h: 8 });
  else for (let x = 4; x + 6 < w; x += 9) if (x + 6 < door - 1 || x > door + 7) panes.push({ x, y: low, w: 6, h: 7 });
  if (h > 25) for (let x = 5; x + 5 < w; x += 10) panes.push({ x, y: 3, w: 5, h: 5 });
  const dim = panes.map(() => r() < 0.14);
  /** The wall at (X, Y), in pixels, two to the unit. */
  const surface = (X: number, Y: number) => {
    const [x, y] = [X >> 1, Y >> 1];
    if (kind === 'brick') return Y % 6 === 5 || (X + (Math.floor(Y / 6) % 2) * 6) % 12 === 11 ? tint(wall, 0.68) : Y % 6 === 0 ? tint(wall, 1.12) : wall;
    if (kind === 'stone') return Y % 8 === 7 || (X + (Math.floor(Y / 8) % 2) * 7) % 14 === 13 ? tint(wall, 0.68) : Y % 8 === 0 || (X + (Math.floor(Y / 8) % 2) * 7) % 14 === 0 ? tint(wall, 1.12) : wall;
    if (kind === 'planks') return Y % 6 === 5 ? tint(wall, 0.72) : Y % 6 === 0 ? tint(wall, 1.1) : (X * 3 + Math.floor(Y / 6) * 11) % 37 === 0 ? tint(wall, 0.8) : wall;
    if (kind === 'timber') {
      const timber = x % 10 < 1 || x === w - 1 || y === 0 || y === 11 || (y < 11 && (x + y) % 10 === 0);
      return timber ? ((X + Y) % 7 === 0 ? tint(beam, 1.25) : beam) : (X * 5 + Y * 3) % 29 === 0 ? tint(wall, 0.9) : wall;
    }
    if (x < 2 || x > w - 3 || y < 2) return tint(wall, X % 4 === 3 ? 0.6 : 0.72);
    return X % 8 === 7 ? tint(wall, 0.86) : wall;
  };
  const front = tex(w * 2, h * 2, (X, Y) => {
    const [x, y] = [X >> 1, Y >> 1];
    if (x >= door - 1 && x <= door + 6 && y >= h - 14) {
      const [dx, dy] = [X - door * 2, Y - (h - 13) * 2];
      if (dx < 0 || dx > 11 || dy < 0) return X === (door - 1) * 2 || dy === -2 ? '#c9c2ac' : '#f0ead8';
      // A wreath with a red bow, and a brass knob.
      const q = Math.hypot(dx - 5.5, dy - 7.5);
      if (Math.abs(q - 3.6) < 1.3) return dy > 9 && Math.abs(dx - 5.5) < 2 ? '#d9333f' : (dx * 3 + dy) % 5 === 0 ? '#e8504a' : (dx + dy) % 3 === 0 ? '#1f6b3a' : '#2c8a4d';
      if (dx > 7 && dx < 10 && dy > 13 && dy < 16) return dy === 14 && dx === 8 ? '#fff0b0' : '#f2c14e';
      const paint = kind === 'brick' ? '#2c6a4d' : '#a3323a';
      return dx % 4 === 3 || dy === 0 ? tint(paint, 0.76) : dx % 4 === 0 ? tint(paint, 1.12) : paint;
    }
    for (const [i, p] of panes.entries()) {
      const [dx, dy] = [x - p.x, y - p.y];
      if (dx < -1 || dy < -1 || dx > p.w || dy > p.h) continue;
      const [fx, fy] = [X - p.x * 2, Y - p.y * 2];
      if (dy === p.h) return fy === p.h * 2 || (fx + 2) % 5 < 3 ? '#eef4fa' : '#c4d3e4'; // snow on the sill
      if (dx < 0 || dy < 0 || dx === p.w) return fx === -1 || fy === -1 || fx === p.w * 2 ? '#f0ead8' : '#c9c2ac';
      if (fx === p.w || fy === p.h) return '#6b4a2e';
      if (dim[i]) return (fx - fy + 40) % 9 < 2 ? '#3d5376' : '#2c3d5c';
      if (kind === 'shop' && dy > p.h >> 1) return ['#d9333f', '#ffd86b', '#45cf7c', '#ffe9b0', '#58b0ff', '#ffe9b0'][(x * 3 + dy * 5) % 6];
      // Curtains drawn to the sides of a lit room
      if (fx < 3 - (fy >> 2) || fx > p.w * 2 - 4 + (fy >> 2)) return fx % 2 ? '#b8434a' : '#963039';
      return fy < 2 ? '#ffe9ae' : fy < p.h ? '#ffd98a' : '#ffc05a';
    }
    return surface(X, Y);
  }, 0.045);
  const side = tex(d * 2, h * 2, (X, Y) => {
    const [x, y] = [X >> 1, Y >> 1];
    if (!(x > 7 && x < 14 && y > h - 15 && y < h - 8)) return surface(X, Y);
    return x === 10 && X % 2 === 0 || y === h - 12 && Y % 2 === 0 ? '#6b4a2e' : Y < (h - 12) * 2 ? '#ffd98a' : '#ffc861';
  }, 0.045);
  const tile = pick(['#5b3a34', '#3c4a5e', '#6a4a30', '#4a3a52']);
  // Shingles under a ragged lip of snow
  const shingle = (X: number, Y: number) => (Y % 4 === 3 || (X + (Y >> 2) * 3) % 6 === 5 ? tint(tile, 0.76) : tile);
  const eaves = tex(w * 2, 8, (X, Y) => (Y < 2 || (Y < 4 && X % 10 < 6) || (Y === 4 && (X % 10 === 2 || X % 10 === 3 || X % 14 === 9)) ? (Y > 2 && X % 3 === 0 ? '#dce6f2' : '#f4f8fc') : shingle(X, Y)));
  const gable = tex(d * 2, 8, (X, Y) => (Y < 2 || (Y === 2 && X % 6 < 3) ? '#f4f8fc' : shingle(X, Y)));
  const boxes: Box[] = [{ x: -w / 2, y: 0, z: -d, w, h, d, f: front, s: side }];
  const steps = kind === 'shop' ? 3 : 4;
  for (let i = 0; i < steps; i++) {
    const inset = i * 3.4 - 2.5;
    boxes.push({ x: -w / 2 - 2 + i * 0.4, y: h + i * 4, z: -d + inset, w: w + 4 - i * 0.8, h: 4, d: d - inset * 2, f: eaves, s: gable, t: snow });
  }
  let smoke: Point | undefined;
  if (r() < 0.75) {
    const cx = (r() < 0.5 ? -1 : 1) * (w / 2 - 8);
    boxes.push({ x: cx - 2.5, y: h + 4, z: -d / 2 - 2.5, w: 5, h: 15, d: 5, f: tex(10, 24, (x, y) => (y % 5 === 4 || (x + (Math.floor(y / 5) % 2) * 4) % 8 === 7 ? '#5f332a' : y % 5 === 0 ? '#a65d49' : '#94513f')), t: snow });
    smoke = { x: cx, y: h + 20, z: -d / 2 };
  }
  if (kind === 'shop') {
    const stripe = tex(w, 3, (x) => (Math.floor(x / 3) % 2 ? '#f4efe2' : wall));
    boxes.push({ x: -w / 2, y: h - 13 + 8, z: 0, w, h: 2.4, d: 5, f: stripe, t: stripe });
    boxes.push({ x: -8, y: h - 4, z: 0, w: 16, h: 5, d: 1.2, f: tex(16, 5, (x, y) => (y > 0 && y < 4 && x > 1 && x < 14 && (x * 7 + y * 3) % 5 < 3 && x % 4 ? '#ffe9b0' : '#3a2a22')) });
  }
  const bulbs: Point[] = [];
  for (let x = -w / 2; x <= w / 2; x += 3.4) bulbs.push({ x, y: h - 0.6 - Math.abs(Math.sin(x * 0.42)) * 1.4, z: 3 });
  return { w: w + 4, door: { x: door + 3 - w / 2, y: 6.5, z: 0 }, boxes, bulbs, smoke, yaw: (r() < 0.5 ? -1 : 1) * (0.14 + r() * 0.2), windows: panes.filter((_, i) => !dim[i]).map((p) => ({ x: p.x + p.w / 2 - w / 2, y: h - p.y - p.h / 2, z: 1 })) };
});

/** The clock tower on the square. */
export const tower = memo((): House => {
  const stone = (x: number, y: number) => (y % 4 === 3 || (x + (Math.floor(y / 4) % 2) * 3) % 6 === 5 ? '#6f7682' : '#949ba7');
  const f = tex(16, 44, (x, y) => {
    const q = Math.hypot(x - 7.5, y - 8);
    if (q < 5) return q > 4 ? '#5a3922' : q > 3.2 && (Math.abs(x - 7.5) < 1 || Math.abs(y - 8) < 1) ? '#8a6a48' : '#fff0c4';
    if (y > 18 && y < 27 && x > 5 && x < 10) return '#ffc861';
    if (y > 32 && x > 4 && x < 11) return y === 33 ? '#f0ead8' : '#7a3a30';
    return stone(x, y);
  }, 0.04);
  const roof = plain('#2f5a50', 10, 4);
  const boxes: Box[] = [{ x: -8, y: 0, z: -16, w: 16, h: 41, d: 16, f }];
  [10, 8, 5.5, 3].forEach((k, i) => boxes.push({ x: -k, y: 41 + i * 3.2, z: -8 - k, w: k * 2, h: 3.2, d: k * 2, f: roof, t: i < 3 ? snow : roof }));
  return { w: 22, door: { x: 0, y: 5, z: 0 }, clock: { x: 0, y: 33.1, z: 0.3 }, boxes, bulbs: [-8, -4.6, -1.2, 2.2, 5.6, 8].map((x) => ({ x, y: 40, z: 2 })), windows: [{ x: 0, y: 33, z: 1 }, { x: 0, y: 19, z: 1 }], yaw: 0.2 };
});

const needles = tex(24, 12, (x, y) => (y < 2 || (y === 2 && x % 7 < 4) ? '#f4f8fc' : y < 4 && x % 8 < 3 ? '#e2ebf4' : (x + Math.abs((y % 6) - 3)) % 4 === 0 ? '#17513b' : (x * 5 + y * 3) % 11 < 2 ? '#2f8a62' : '#23704f'));
/** A pine in tiers. Returns the bulbs to hang on it, too. */
export function pine(h: number, lit = false, girth = 0.34): { boxes: Box[]; bulbs: Point[] } {
  const boxes: Box[] = [{ x: -1.5, y: 0, z: -1.5, w: 3, h: h * 0.2, d: 3, f: wood }];
  const bulbs: Point[] = [];
  const tiers = Math.max(3, Math.round(h / 6));
  for (let i = 0; i < tiers; i++) {
    const k = (h * girth * (tiers - i)) / tiers + 1;
    const y = h * 0.14 + (i * h * 0.86) / tiers;
    boxes.push({ x: -k, y, z: -k, w: k * 2, h: (h * 0.86) / tiers, d: k * 2, f: needles, t: snow });
    if (lit) for (let j = 0; j < Math.max(2, k * 0.9); j++) bulbs.push({ x: -k + ((j + (i % 2) * 0.5) * 2 * k) / Math.max(2, k * 0.9), y: y + 1 + ((i + j) % 2), z: k + 0.4 });
  }
  return { boxes, bulbs };
}
export const star: Box[] = [
  { x: -1, y: -3.5, z: -1, w: 2, h: 7, d: 2, f: plain('#ffe27a', 2, 4, 0.02), glow: true },
  { x: -3.5, y: -1, z: -1, w: 7, h: 2, d: 2, f: plain('#ffd24a', 4, 2, 0.02), glow: true },
];
export const lamp: Box[] = [
  { x: -1, y: 0, z: -1, w: 2, h: 30, d: 2, f: plain('#2b2f38', 2, 12) },
  { x: -2, y: 0, z: -2, w: 4, h: 3, d: 4, f: plain('#2b2f38', 4, 3) },
  { x: -2.6, y: 30, z: -2.6, w: 5.2, h: 6, d: 5.2, f: tex(5, 6, (x, y) => (x % 4 === 0 || y === 5 ? '#2b2f38' : '#ffe08a'), 0.02), glow: true },
  { x: -3.4, y: 36, z: -3.4, w: 6.8, h: 1.8, d: 6.8, f: plain('#2b2f38'), t: snow },
  { x: -3, y: 24, z: 0.8, w: 6, h: 3, d: 1.2, f: tex(6, 3, (x, y) => (y === 1 && (x === 2 || x === 3) ? '#d9333f' : '#2c8a4d')) },
];
export const bench: Box[] = [
  { x: -11, y: 5, z: -4, w: 22, h: 1.6, d: 6, f: wood }, { x: -11, y: 8, z: -5, w: 22, h: 5, d: 1.2, f: wood, t: snow },
  { x: -10, y: 0, z: -3, w: 2, h: 5, d: 4, f: plain('#2b2f38') }, { x: 8, y: 0, z: -3, w: 2, h: 5, d: 4, f: plain('#2b2f38') },
];
export const stall = memo((seed: number): Box[] => {
  const c = ['#c21f2c', '#2c8a4d', '#35558c', '#c9852b'][seed % 4];
  const awning = tex(30, 4, (x, y) => (y === 3 && x % 5 === 4 ? '#f4efe2' : Math.floor(x / 3) % 2 ? '#f4efe2' : c));
  const goods = [['#d9333f', '#f2c14e', '#7a4a2a'], ['#a8713c', '#e0b070', '#f4efe2'], ['#58b0ff', '#d9333f', '#f2c14e'], ['#f0ead8', '#c21f2c', '#2c8a4d']][seed % 4];
  const out: Box[] = [
    { x: -15, y: 0, z: -4, w: 30, h: 11, d: 8, f: tex(30, 11, (x, y) => (y === 0 ? '#eef4fa' : x % 5 === 4 ? '#5d3b22' : '#8a5a34')), t: wood },
    { x: -15, y: 0, z: -14, w: 1.6, h: 39, d: 1.6, f: wood }, { x: 13.4, y: 0, z: -14, w: 1.6, h: 39, d: 1.6, f: wood },
    { x: -15, y: 11, z: 2, w: 1.6, h: 28, d: 1.6, f: wood }, { x: 13.4, y: 11, z: 2, w: 1.6, h: 28, d: 1.6, f: wood },
    { x: -17, y: 38, z: -16, w: 34, h: 3.4, d: 23, f: awning, t: snow },
  ];
  for (let i = 0; i < 7; i++) out.push({ x: -13 + i * 3.8, y: 11, z: -1 + (i % 2) * 1.6, w: 2.8, h: 1.8 + (i % 3), d: 2.8, f: plain(goods[i % 3], 3, 3) });
  return out;
});
/** A snowman, from first snowball to finished, in seven stages. */
export const snowman = memo((stage: number): Box[] => {
  const ball = plain('#f4f8fc', 6, 6, 0.025);
  const grow = Math.min(1, 0.4 + stage * 0.3);
  const out: Box[] = [{ x: -6 * grow, y: 0, z: -6 * grow, w: 12 * grow, h: 9 * grow, d: 12 * grow, f: ball }];
  if (stage > 2) out.push({ x: -4.5, y: 9, z: -4.5, w: 9, h: 8, d: 9, f: tex(9, 8, (x, y) => (x === 4 && y % 3 === 1 && stage > 5 ? '#26232c' : '#f4f8fc'), 0.025) });
  if (stage > 3) out.push({ x: -3.5, y: 17, z: -3.5, w: 7, h: 7, d: 7, f: stage > 4 ? tex(7, 7, (x, y) => ((y === 2 && (x === 1 || x === 5)) || (y === 5 && x > 1 && x < 5) ? '#26232c' : '#f4f8fc'), 0.025) : ball, t: ball });
  if (stage > 4) out.push({ x: -0.7, y: 20, z: 3.5, w: 1.4, h: 1.4, d: 4, f: plain('#f08a2c', 2, 2) }, { x: -11, y: 13, z: -0.5, w: 7, h: 1, d: 1, f: wood }, { x: 4, y: 13, z: -0.5, w: 7, h: 1, d: 1, f: wood });
  if (stage > 5) out.push({ x: -4.8, y: 15.4, z: -4.8, w: 9.6, h: 2, d: 9.6, f: plain('#c21f2c') }, { x: -5, y: 24, z: -5, w: 10, h: 1, d: 10, f: plain('#26232c') }, { x: -3, y: 25, z: -3, w: 6, h: 5, d: 6, f: tex(6, 5, (_x, y) => (y === 3 ? '#c21f2c' : '#26232c')), t: snow });
  return out;
});
export const hearth: Box[] = [
  ...[0, 1, 2, 3, 4, 5, 6, 7].map((i): Box => ({ x: Math.cos((i / 8) * 6.283) * 6 - 1.5, y: 0, z: Math.sin((i / 8) * 6.283) * 6 - 1.5, w: 3, h: 2.4, d: 3, f: plain('#7a818d', 3, 3), t: i % 3 ? undefined : snow })),
  { x: -5, y: 1, z: -1.2, w: 10, h: 2.2, d: 2.4, f: wood, ry: 0.6 }, { x: -5, y: 2.4, z: -1.2, w: 10, h: 2.2, d: 2.4, f: wood, ry: -0.7 },
];
export const sleigh: Box[] = [
  { x: -15, y: 0, z: -7, w: 30, h: 1.4, d: 1.6, f: plain('#f2c14e') }, { x: -15, y: 0, z: 6, w: 30, h: 1.4, d: 1.6, f: plain('#f2c14e') },
  { x: -13, y: 3, z: -7, w: 25, h: 7, d: 14, f: tex(25, 7, (x, y) => (y === 0 || y === 6 || (y === 3 && x % 4 === 1) ? '#f2c14e' : '#b01b27')) },
  { x: -15, y: 8, z: -7, w: 4, h: 10, d: 14, f: tex(4, 10, (_x, y) => (y === 0 ? '#f2c14e' : '#b01b27')), t: snow },
  ...[['#2c8a4d', '#f6f3ea'], ['#3a6fc0', '#ffd86b'], ['#f0ead8', '#c21f2c'], ['#8d55a8', '#ffd86b'], ['#c21f2c', '#ffd86b']].map(([c, l], i): Box => ({
    x: -10 + (i % 3) * 6.5, y: 10 + (i > 2 ? 6 : 0), z: -4 + (i % 2) * 3, w: 6, h: 6, d: 6, f: tex(6, 6, (x, y) => (x === 2 || y === 2 ? l : c)),
  })),
];
export const presents = memo((seed: number): Box[] => {
  const r = random(seed);
  return Array.from({ length: 6 }, (_, i): Box => {
    const [c, l] = [['#c21f2c', '#ffd86b'], ['#2c8a4d', '#f6f3ea'], ['#3a6fc0', '#f6f3ea'], ['#f2c14e', '#c21f2c'], ['#8d55a8', '#ffd86b']][Math.floor(r() * 5)];
    const k = 4 + r() * 3;
    return { x: -16 + i * 5.2, y: 0, z: r() * 5, w: k, h: 3 + r() * 4, d: k, f: tex(6, 5, (x, y) => (x === 2 || y === 2 ? l : c)) };
  });
});

export const bulb = (p: Point, n: number): Bulb => ({ ...p, c: LIGHTS[n % LIGHTS.length], n });

const ink = plain('#26232c', 1, 4, 0.02);
/** Hands for the clock, at the right time. */
export function hands(at: Point, when: Date): Box[] {
  const m = (when.getMinutes() / 60) * Math.PI * 2;
  const h = ((when.getHours() % 12) / 12) * Math.PI * 2 + m / 12;
  const hand = (len: number, w: number, turn: number, z: number): Box => ({ x: at.x - w / 2, y: at.y - 0.4, z: at.z + z, w, h: len, d: 0.3, f: ink, rz: -turn, px: at.x, py: at.y, pz: at.z });
  return [hand(3, 1.1, h, 0), hand(4.3, 0.8, m, 0.35)];
}
const amber = plain('#ffc05a', 4, 6, 0.04);
const night = plain('#22314e', 4, 4, 0.04);
const shape = plain('#5a3418', 3, 4, 0.05);
/** An open door with the light behind it. `k` runs from shut to open. */
export const opened = (d: Point, k: number): Box[] => [
  { x: d.x - 3, y: 0, z: d.z + 0.1, w: 6, h: 13, d: 0.2, f: amber, glow: true },
  { x: d.x - 3, y: 0, z: d.z + 0.4, w: 6, h: 13, d: 0.8, f: plank },
].map((b, i) => (i ? { ...b, w: 6 * (1 - k * 0.8) } : b));
/** A window gone dark, or someone passing behind it. */
export const asleep = (p: Point): Box => ({ x: p.x - 3, y: p.y - 3.4, z: 0.15, w: 6, h: 6.6, d: 0.1, f: night });
export const shadowOf = (p: Point, k: number): Box[] => [
  { x: p.x - 1.2 + k * 1.6, y: p.y - 3.4, z: 0.15, w: 2.6, h: 3.4, d: 0.1, f: shape },
  { x: p.x - 0.8 + k * 1.6, y: p.y, z: 0.15, w: 1.8, h: 2, d: 0.1, f: shape },
];

const iron = plain('#2b2f38', 6, 6);
const brass = plain('#f2c14e', 3, 3);
/** The little steam engine and its carriages. `turn` rolls the wheels. */
export function engine(turn: number): Box[] {
  return [
    { x: -14, y: 5, z: -5, w: 26, h: 3, d: 10, f: iron },
    { x: -2, y: 8, z: -4, w: 15, h: 9, d: 8, f: boiler, t: boiler },
    { x: 13, y: 9, z: -3, w: 1.2, h: 7, d: 6, f: brass }, { x: 14, y: 11.5, z: -1.2, w: 1.4, h: 2.6, d: 2.4, f: beamLight, glow: true },
    { x: -14, y: 8, z: -5, w: 12, h: 15, d: 10, f: cab, s: iron, t: iron }, { x: -15.5, y: 23, z: -6, w: 15, h: 1.6, d: 12, f: iron, t: snow },
    { x: 7, y: 17, z: -1.6, w: 3.2, h: 6, d: 3.2, f: iron }, { x: 6.2, y: 22, z: -2.4, w: 4.8, h: 2, d: 4.8, f: brass },
    { x: 2, y: 17, z: -1.2, w: 2.4, h: 2.6, d: 2.4, f: brass },
    { x: 12, y: 2, z: -5, w: 5, h: 3, d: 10, f: red },
    ...wheels([-10, -2, 6, 12], turn),
  ];
}
export function carriage(n: number, turn: number): Box[] {
  return [
    { x: -12, y: 5, z: -5, w: 24, h: 8, d: 10, f: wagons[n % wagons.length], t: seat },
    { x: -14.5, y: 5.5, z: -1, w: 3, h: 1.4, d: 2, f: iron }, { x: 11.5, y: 5.5, z: -1, w: 3, h: 1.4, d: 2, f: iron },
    ...wheels([-7, 7], turn),
  ];
}
const boiler = tex(15, 9, (x, y) => (x % 6 === 2 ? '#f2c14e' : tint('#1f6f4a', y < 3 ? 1.15 : 0.95)));
const cab = tex(12, 15, (x, y) => (x > 2 && x < 9 && y > 2 && y < 8 ? '#ffd98a' : y === 10 ? '#f2c14e' : '#b01b27'));
const beamLight = plain('#fff3c0', 2, 2, 0.02);
const red = plain('#b01b27', 4, 3);
const seat = plain('#5d3b22');
const wagons = ['#b01b27', '#2b5fa8', '#c9852b', '#2c8a4d'].map((c) => tex(24, 8, (x, y) => (y === 0 || y === 7 ? '#f2c14e' : x % 8 === 0 ? tint(c, 0.7) : (x + 4) % 8 === 0 && y === 3 ? '#f6f3ea' : c)));
const spoke = tex(4, 4, (x, y) => (x === y || x === 3 - y ? '#f2c14e' : '#3a2f33'));
function wheels(at: number[], turn: number): Box[] {
  return at.map((x) => ({ x: x - 2.6, y: 0, z: 4.4, w: 5.2, h: 5.2, d: 1.2, f: spoke, rz: -turn, px: x, py: 2.6, pz: 5 }));
}
/** A small sled with rails; someone sits on it. */
export const sled: Box[] = [
  { x: -3, y: 2.4, z: -8, w: 6, h: 1.2, d: 15, f: wood }, { x: -3, y: 0, z: -8, w: 1, h: 2.4, d: 16, f: red }, { x: 2, y: 0, z: -8, w: 1, h: 2.4, d: 16, f: red },
];

// Signs over people's heads
const INK: Record<string, string> = { r: '#d9333f', d: '#8c1220', w: '#ffffff', k: '#2a2a33', y: '#f2b43c', g: '#2c8a4d', b: '#3a7fd0', o: '#f08a2c', n: '#8a5a34', s: '#9fb0c4', p: '#f3c9a5', c: '#6b3a1e' };
export const BUBBLE = sign([' wwwwwwwww ', 'wwwwwwwwwww', 'wwwwwwwwwww', 'wwwwwwwwwww', 'wwwwwwwwwww', 'wwwwwwwwwww', 'wwwwwwwwwww', 'wwwwwwwwwww', 'wwwwwwwwwww', ' wwwwwwwww ', '    www    ', '     w     '], INK);
const draw = (...rows: string[]) => sign(rows, INK);
export const ICONS: Record<Icon, Tex> = {
  heart: draw(' rr rr ', 'rrrrrrr', 'rrrrrrr', ' rrrrr ', '  rrr  ', '   r   ', '       '),
  note: draw('  kkkkk', '  k   k', '  k   k', '  k   k', ' kk  kk', 'kkk kkk', ' k   k '),
  mug: draw('  s s  ', ' s s   ', 'rrrrr  ', 'rcccrrr', 'rrrrr r', 'rrrrrrr', ' rrr   '),
  gift: draw(' yy yy ', '  yyy  ', 'rrryrrr', 'yyyyyyy', 'rrryrrr', 'rrryrrr', 'rrryrrr'),
  snow: draw('b  b  b', ' b b b ', '  bbb  ', 'bbbbbbb', '  bbb  ', ' b b b ', 'b  b  b'),
  what: draw('  kkk  ', ' k   k ', '     k ', '   kk  ', '   k   ', '       ', '   k   '),
  wow: draw('  rrr  ', '  rrr  ', '  rrr  ', '   r   ', '   r   ', '       ', '   r   '),
  dots: draw('       ', '       ', '       ', 'kk kk k', 'kk kk k', '       ', '       '),
  laugh: draw(' yyyyy ', 'ykyyyky', 'yyyyyyy', 'ykkkkky', 'ykwwwky', ' ykkky ', '  yyy  '),
  cross: draw('r     r', ' rr rr ', '  k k  ', '       ', '  kkk  ', ' k   k ', '       '),
  sleep: draw('bbbb   ', '  b    ', ' b     ', 'bbbb   ', '    bbb', '     b ', '    bbb'),
  santa: draw('   rrw ', '  rrrr ', ' rrrrrr', 'wwwwwww', ' pkpkp ', ' wwwww ', '  www  '),
  train: draw('k      ', 'k  ggg ', 'gggg g ', 'gggggg ', 'ggggggr', ' kk kk ', ' kk kk '),
  snowman: draw('  kkk  ', ' kkkkk ', '  sss  ', '  sos  ', ' sssss ', ' sssss ', '  sss  '),
  house: draw('   r   ', '  rrr  ', ' rrrrr ', 'rrrrrrr', ' nynyn ', ' nnnnn ', ' nnknn '),
  letter: draw('       ', 'sssssss', 'srsssrs', 'ssrsrss', 'sssrsss', 'sssssss', '       '),
  fire: draw('   r   ', '  rr   ', '  rrr  ', ' rroor ', ' royor ', ' royyr ', '  rrr  '),
  skate: draw(' bbb   ', ' bbb   ', ' bbbb  ', ' bbbbbb', '       ', 'ssssssk', '      k'),
  star: draw('   y   ', '   y   ', 'yyyyyyy', ' yyyyy ', '  yyy  ', ' yy yy ', ' y   y '),
  dog: draw('n    n ', 'nn  nn ', 'nnnnnn ', 'nknnkn ', 'nnnnnn ', ' nkkn  ', '  nn   '),
};

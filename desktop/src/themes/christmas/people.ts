import { memo, random, tex, tint, type Box, type Tex } from './voxel';

/** How a body is held. Angles in radians; an arm or leg swings forward with a negative number. */
export interface Pose {
  la: number; ra: number; // arms forward
  lo: number; ro: number; // arms outward
  le: number; re: number; // elbows, bent
  ll: number; rl: number; // legs
  lk: number; rk: number; // knees, bent
  head: number; nod: number;
  up: number; // off the ground
  low: number; // crouching
  flap: number; // the scarf in the wind
  sit: boolean; sing: boolean; blink: boolean;
}
export const rest = (): Pose => ({ la: 0, ra: 0, lo: 0.06, ro: 0.06, le: 0.12, re: 0.12, ll: 0, rl: 0, lk: 0, rk: 0, head: 0, nod: 0, up: 0, low: 0, flap: 0, sit: false, sing: false, blink: false });

const part = (t: Tex, from: number, h: number): Tex => ({ ...t, v: t.v + from, h });
/** Where a limb's middle joint goes when its upper half, 6 long, swings from (px, py). */
function joint(px: number, py: number, rx: number, rz: number) {
  const reach = 6 * Math.cos(rx);
  return { x: px + reach * Math.sin(rz), y: py - reach * Math.cos(rz), z: -6 * Math.sin(rx) };
}

export type Held = 'gift' | 'lantern' | 'book' | 'cane' | 'mug' | 'shovel' | 'sack' | 'basket' | 'accordion' | 'bell' | 'balloon';
export type Hat = 'beanie' | 'santa' | 'elf' | 'top' | 'muffs' | 'hood' | 'antlers' | 'flat' | 'none' | 'chef';

export interface Look {
  kid?: boolean; hat?: Hat; held?: Held; beard?: boolean; skirt?: boolean; coat?: string; santa?: boolean; elf?: boolean; apron?: boolean; old?: boolean;
}

const SKIN = ['#f3c9a5', '#e8b48c', '#d99e73', '#c08457', '#a06a42', '#7d4e2f', '#5f3a24', '#f7d7bd'];
const HAIR = ['#2a1c14', '#4a2f1c', '#6e4524', '#94602c', '#c99544', '#e4c376', '#b34a22', '#17151a'];
const COAT = ['#b3262f', '#1f6f4a', '#2b5fa8', '#c9852b', '#7a3f91', '#1f7f86', '#d2577a', '#5b6b7d', '#8a4b2a', '#e0dccf', '#364a8a', '#a8b13a'];
const WOOL = ['#d9333f', '#f0ead8', '#2f8f5b', '#f2b43c', '#4a86d0', '#8d55a8', '#e67f9d', '#39465c'];
const LEGS = ['#2b3550', '#3a3230', '#4d5a6e', '#59402c', '#27303b', '#5b5446'];

export interface Person {
  scale: number;
  boxes: (p: Pose) => Box[];
  look: Look;
}

/** Everyone gets their own face, hair, coat, hat, scarf, mittens and boots. */
export const person = memo((seed: number, look: Look = {}): Person => {
  const r = random(seed * 7919 + 13);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const skin = pick(SKIN);
  const hair = look.old || look.santa ? '#e9e8e4' : pick(HAIR);
  const coat = look.santa ? '#c21f2c' : look.elf ? '#2c8a4d' : look.coat ?? pick(COAT);
  const wool = look.santa ? '#f6f3ea' : pick(WOOL.filter((c) => c !== coat));
  const legs = look.santa ? '#b01b27' : look.elf ? '#c93a3f' : pick(LEGS);
  const boots = look.santa ? '#1d1b1f' : pick(['#3b2618', '#22201f', '#6b4425', '#4b2d3a']);
  const hat: Hat = look.hat ?? (look.santa ? 'santa' : look.elf ? 'elf' : pick<Hat>(['beanie', 'beanie', 'beanie', 'santa', 'elf', 'top', 'muffs', 'hood', 'antlers', 'flat', 'none']));
  const beard = look.beard ?? (!look.kid && !look.skirt && r() < 0.25);
  const long = look.skirt ?? (!beard && r() < 0.5);
  const skirt = look.skirt ?? (long && r() < 0.45);
  const glasses = r() < 0.2;
  const eye = pick(['#3a6fb0', '#3f7d4c', '#5a3a20', '#33291f', '#5c7f8c']);
  const fringe = Math.floor(r() * 4);
  const lips = tint(skin, 0.68);
  const freckles = r() < 0.3;

  const face = (shut: boolean, sing: boolean) =>
    tex(8, 8, (x, y) => {
      if (y < 2 || (y === 2 && [x < 3, x > 4, x < 2 || x > 5, x % 3 === 0][fringe])) return hair;
      if (long && y < 7 && (x === 0 || x === 7)) return hair;
      if (y === 3 && (x === 1 || x === 2 || x === 5 || x === 6)) return glasses ? '#2b2b30' : tint(hair, 0.85);
      if (y === 4) {
        if (x === 1 || x === 6) return shut ? tint(skin, 0.8) : '#ffffff';
        if (x === 2 || x === 5) return shut ? tint(skin, 0.7) : eye;
        if (glasses && (x === 3 || x === 4)) return '#2b2b30';
      }
      if (y === 5 && (x === 3 || x === 4)) return beard ? tint(skin, 0.86) : tint(skin, 0.84);
      if (sing && (y === 6 || y === 7) && x > 2 && x < 5) return y === 6 ? '#5a1720' : '#a83a44';
      if (beard && (y > 5 || (y === 5 && (x < 2 || x > 5)))) return y === 6 && x > 2 && x < 5 ? lips : hair;
      if (y === 5 && (x === 1 || x === 6)) return hex2(skin, '#e8636a', freckles ? 0.45 : 0.3); // cold cheeks
      if (y === 6 && x > 1 && x < 6) return x === 2 || x === 5 ? tint(skin, 0.86) : lips;
      return skin;
    }, 0.035);
  const faces = [face(false, false), face(true, false), face(false, true)];
  const headSide = tex(8, 8, (x, y) => (y < 3 || (long && x > 1) || (x > 4 && y < 6) ? hair : y === 4 && x === 4 ? tint(skin, 0.82) : beard && y > 5 && x < 3 ? hair : skin), 0.05);
  const headBack = tex(8, 8, (_x, y) => (y < (long ? 8 : 6) ? hair : skin), 0.06);
  const crown = tex(8, 8, hair, 0.08);

  // Coats: buttons and belt, a knitted yoke, stripes, or a check.
  const style = look.santa || look.elf ? 0 : Math.floor(r() * 5);
  const trim = look.santa ? '#f6f3ea' : look.elf ? '#f2c14e' : wool;
  const cloth = (x: number, y: number, w: number, front: boolean) => {
    const dark = tint(coat, 0.72);
    if (look.apron && front && x > 0 && x < w - 1 && y > 2) return y === 3 || y === 7 ? '#d8d2c4' : '#f4efe2';
    if (y === 11) return look.santa ? trim : dark;
    if (style === 0) {
      if (y === 8) return x === 3 || x === 4 ? '#f2c14e' : '#2a2224';
      if (front && (x === 3 || x === 4)) return look.santa ? trim : y % 3 === 1 ? '#f2c14e' : dark;
    }
    if (style === 1 && y > 1 && y < 7) return [trim, coat, (x + y) % 2 ? trim : coat, coat, trim][y - 2];
    if (style === 2 && y % 4 > 1) return trim;
    if (style === 3 && (x % 4 === 0 || y % 4 === 0)) return x % 4 === 0 && y % 4 === 0 ? trim : dark;
    if (style === 4 && front) {
      if (x === 3) return y % 3 === 0 ? trim : dark; // zip and pockets
      if (y === 8 && (x < 3 || x > 4)) return dark;
    }
    return coat;
  };
  const bodyF = tex(8, 12, (x, y) => cloth(x, y, 8, true));
  const bodyB = tex(8, 12, (x, y) => cloth(x, y, 8, false));
  const bodyS = tex(4, 12, (x, y) => cloth(x, y, 4, false));
  const mitten = look.santa ? '#26252b' : wool;
  const arm = tex(4, 12, (x, y) => (y > 9 ? mitten : y === 9 ? (look.santa ? trim : tint(coat, 0.7)) : style === 2 && y % 4 > 1 ? trim : style === 1 && y === 3 ? trim : coat));
  const leg = tex(4, 12, (_x, y) => (y > 8 ? boots : y === 8 ? (look.santa ? trim : tint(boots, 1.5)) : look.elf && y % 3 === 0 ? '#f0ead8' : legs));
  const sole = tex(4, 4, tint(boots, 0.9));
  const top = tex(8, 4, coat);
  const scarf = tex(8, 3, (x, y) => ((x + y) % 4 < 2 ? wool : tint(wool, 0.72)));
  const scarfOn = !look.santa && !look.elf && r() < 0.75;
  const cap = hats(hat, look.santa ? '#c21f2c' : look.elf ? '#2c8a4d' : wool, coat);
  const held = look.held && holds(look.held, r);
  const skirtT = tex(10, 8, (x, y) => (y === 7 ? trim : (x + (y >> 1)) % 4 === 0 ? tint(coat, 0.8) : coat));
  const belly = look.santa ? 1.2 : 0;

  const [armTop, armEnd, legTop, legEnd] = [part(arm, 0, 6), part(arm, 6, 6), part(leg, 0, 6), part(leg, 6, 6)];
  const boxes = (p: Pose): Box[] => {
    const bend = p.sit ? 0 : Math.acos(1 - Math.min(5, Math.max(0, p.low)) / 12);
    const hip = 12 + (p.sit ? -6 : p.up - Math.max(0, p.low));
    const neck = hip + 12;
    const headTurn = { ry: p.head, rx: p.nod, py: neck };
    const out: Box[] = [
      { x: -4, y: neck, z: -4, w: 8, h: 8, d: 8, f: faces[p.sing ? 2 : p.blink ? 1 : 0], b: headBack, s: headSide, t: crown, ...headTurn },
      { x: -4 - belly, y: hip, z: -2 - belly, w: 8 + belly * 2, h: 12, d: 4 + belly * 2, f: bodyF, b: bodyB, s: bodyS, t: top },
    ];
    const hands: Partial<Box>[] = [];
    const shifts: { x: number; y: number; z: number }[] = [];
    for (const side of [-1, 1]) {
      const left = side < 0;
      // The arm
      const [rx, rz, e] = left ? [p.la, -p.lo, p.le] : [p.ra, p.ro, p.re];
      const [px, py] = [side * (4 + belly), hip + 11];
      const x = left ? -8 - belly : 4 + belly;
      out.push({ x, y: hip + 5.6, z: -2, w: 4, h: 6.4, d: 4, f: armTop, t: top, rx, rz, px, py });
      const j = joint(px, py, rx, rz);
      const by = { x: j.x - px, y: j.y - (py - 6), z: j.z };
      const turn = { rx: rx - e, rz, px: j.x, py: j.y, pz: j.z };
      out.push({ x: x + 0.05 + by.x, y: hip - 0.6 + by.y, z: -1.95 + by.z, w: 3.9, h: 6.4, d: 3.9, f: armEnd, t: top, ...turn });
      hands.push(turn);
      shifts.push(by);
      // The leg
      const swing = p.sit ? -1.5 : (left ? p.ll : p.rl) - bend;
      const knee = p.sit ? 1.4 + (left ? p.ll : p.rl) : (left ? p.lk : p.rk) + bend * 2;
      const lx = left ? -4 : 0.1;
      out.push({ x: lx, y: hip - 6.4, z: -2, w: 3.9, h: 6.8, d: 4, f: legTop, rx: swing, px: side * 2, py: hip });
      const k = joint(side * 2, hip, swing, 0);
      const ky = k.y - (hip - 6);
      out.push({ x: lx + 0.05, y: hip - 12 + ky, z: -1.95 + k.z, w: 3.8, h: 6.3, d: 3.9, f: legEnd, t: sole, rx: swing + knee, px: side * 2, py: k.y, pz: k.z });
    }
    if (skirt && !p.sit) out.push({ x: -5, y: hip - 6, z: -3, w: 10, h: 8, d: 6, f: skirtT, rx: p.flap * 0.18, py: hip + 2 });
    if (scarfOn) out.push({ x: -4.6, y: neck - 1.6, z: -3, w: 9.2, h: 3, d: 6.4, f: scarf }, { x: 1, y: neck - 8, z: 2.2, w: 2.6, h: 7, d: 1, f: scarf, rx: -0.12 - Math.abs(p.flap) * 0.7, rz: p.flap * 0.5, px: 2.3, py: neck - 1, pz: 2.7 });
    if (beard && (look.santa || look.old)) out.push({ x: -3, y: neck - 4, z: 3, w: 6, h: 5, d: 2, f: crown, ...headTurn });
    for (const b of cap) out.push({ ...b, y: b.y + neck, ...headTurn });
    if (held) {
      const i = held.hand === 'left' ? 0 : 1;
      const [turn, by] = held.hand === 'both' ? [{}, { x: 0, y: 0, z: 0 }] : [hands[i], shifts[i]];
      for (const b of held.boxes) out.push({ ...b, x: b.x + by.x, y: b.y + hip + by.y, z: b.z + by.z, ...turn });
    }
    return out;
  };
  return { scale: look.kid ? 0.68 + r() * 0.1 : 0.94 + r() * 0.12, boxes, look };
});

function hex2(a: string, b: string, k: number) {
  const n = (c: string, i: number) => parseInt(c.slice(i, i + 2), 16);
  return `#${[1, 3, 5].map((i) => Math.round(n(a, i) * (1 - k) + n(b, i) * k).toString(16).padStart(2, '0')).join('')}`;
}

/** Hats, measured from the neck. */
function hats(kind: Hat, wool: string, coat: string): Box[] {
  const t = (c: string, w = 8, h = 4) => tex(w, h, c);
  const brim = (c: string): Box => ({ x: -4.6, y: 5.6, z: -4.6, w: 9.2, h: 2.2, d: 9.2, f: t(c, 9, 2) });
  const white = '#f6f3ea';
  switch (kind) {
    case 'beanie': {
      const knit = tex(8, 4, (x, y) => (y === 1 ? white : y === 2 && x % 2 ? white : wool));
      return [{ x: -4.4, y: 6, z: -4.4, w: 8.8, h: 4, d: 8.8, f: knit, t: t(wool, 8, 8) }, { x: -1.5, y: 10, z: -1.5, w: 3, h: 3, d: 3, f: t(white, 3, 3) }];
    }
    case 'santa':
      return [brim(white), { x: -4, y: 7.8, z: -4, w: 8, h: 3, d: 8, f: t('#c21f2c') }, { x: -2, y: 10.8, z: -2.5, w: 5, h: 2.5, d: 5, f: t('#c21f2c') }, { x: 2.5, y: 10, z: -1.5, w: 3, h: 3, d: 3, f: t(white, 3, 3) }];
    case 'elf':
      return [brim('#f2c14e'), { x: -3.6, y: 7.8, z: -3.6, w: 7.2, h: 3, d: 7.2, f: t('#2c8a4d') }, { x: -2, y: 10.8, z: -2, w: 4, h: 3, d: 4, f: t('#2c8a4d') }, { x: -1, y: 13.8, z: -1, w: 2, h: 2, d: 2, f: t('#ffd86b', 2, 2) }];
    case 'top': {
      const band = tex(6, 6, (_x, y) => (y === 4 ? '#c21f2c' : '#26232c'));
      return [{ x: -5.5, y: 7, z: -5.5, w: 11, h: 1.2, d: 11, f: t('#26232c') }, { x: -3.4, y: 8.2, z: -3.4, w: 6.8, h: 6, d: 6.8, f: band, t: t('#322e3a') }];
    }
    case 'muffs':
      return [{ x: -5.6, y: 2.5, z: -1.8, w: 1.8, h: 3.6, d: 3.6, f: t(wool, 3, 3) }, { x: 3.8, y: 2.5, z: -1.8, w: 1.8, h: 3.6, d: 3.6, f: t(wool, 3, 3) }, { x: -4.6, y: 8, z: -0.8, w: 9.2, h: 1, d: 1.6, f: t('#3a3640') }];
    case 'hood': {
      const c = t(coat, 9, 9);
      return [{ x: -4.7, y: 7, z: -4.7, w: 9.4, h: 2, d: 9.2, f: c }, { x: -4.7, y: 0, z: -4.9, w: 9.4, h: 7.4, d: 5, f: c }];
    }
    case 'antlers': {
      const horn = t('#7a5230', 2, 4);
      const side = (s: number): Box[] => [{ x: s * 3 - 0.6, y: 8, z: -0.6, w: 1.2, h: 5, d: 1.2, f: horn }, { x: s > 0 ? 3 : -5.6, y: 10, z: -0.6, w: 2.6, h: 1.2, d: 1.2, f: horn }];
      return [{ x: -4.5, y: 7.4, z: -1, w: 9, h: 1, d: 2, f: t('#c21f2c') }, ...side(-1), ...side(1)];
    }
    case 'flat':
      return [{ x: -4.5, y: 7, z: -4.5, w: 9, h: 2.4, d: 9, f: t('#6d6152', 9, 3) }, { x: -3.5, y: 6.8, z: 4, w: 7, h: 1, d: 2.4, f: t('#5a5044') }];
    case 'chef':
      return [{ x: -4.2, y: 7, z: -4.2, w: 8.4, h: 3, d: 8.4, f: t(white) }, { x: -5, y: 10, z: -5, w: 10, h: 4, d: 10, f: t(white) }];
    default:
      return [];
  }
}

/** Things to carry, measured from the hip. */
function holds(kind: Held, r: () => number): { hand: 'left' | 'right' | 'both'; boxes: Box[] } {
  const t = (c: string, w = 4, h = 4) => tex(w, h, c);
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, f: Tex, more: Partial<Box> = {}): Box => ({ x, y, z, w, h, d, f, ...more });
  switch (kind) {
    case 'gift': {
      const [paper, ribbon] = [['#c21f2c', '#ffd86b'], ['#2c8a4d', '#f6f3ea'], ['#3a6fc0', '#f6f3ea'], ['#f0ead8', '#c21f2c'], ['#8d55a8', '#ffd86b']][Math.floor(r() * 5)];
      const wrap = tex(7, 6, (x, y) => (x === 3 || y === 2 ? ribbon : (x + y) % 3 ? paper : tint(paper, 0.88)));
      return { hand: 'both', boxes: [box(-4, 3, 4, 8, 6, 6, wrap), box(-1.5, 9, 6, 3, 1.6, 2, t(ribbon, 3, 2), { })] };
    }
    case 'lantern':
      return { hand: 'right', boxes: [box(4.8, -7, -1.8, 3.6, 5, 3.6, tex(3, 4, (x, y) => (y === 0 || y === 3 || (x !== 1 && y === 1) ? '#3a3230' : '#ffd86b'), 0.02), { glow: true })] };
    case 'book':
      return { hand: 'both', boxes: [box(-4, 5, 5, 8, 5.5, 1, tex(8, 5, (x, y) => (x === 0 || x === 7 ? '#8c1220' : '#a82432')), { t: t('#f8efdc') })] };
    case 'cane':
      return { hand: 'right', boxes: [box(5.2, -9, -0.8, 1.6, 13, 1.6, tex(1, 8, (_x, y) => (y % 2 ? '#d9333f' : '#fff6ee'))), box(5.2, 2.6, 0.6, 1.6, 1.6, 3, t('#fff6ee', 2, 2))] };
    case 'mug':
      return { hand: 'right', boxes: [box(4.6, -1.8, 1, 3.4, 3.4, 3.4, t('#f0ead8', 3, 3), { t: t('#6b3a1e', 3, 3) })] };
    case 'shovel':
      return { hand: 'right', boxes: [box(5.3, -12, 0.5, 1.4, 20, 1.4, t('#8a5a34', 1, 8)), box(3.4, -17, 0, 5.4, 6, 1.4, t('#9fb0c4', 5, 5))] };
    case 'sack':
      return { hand: 'both', boxes: [box(-5, 1, -10, 10, 11, 8, tex(8, 8, (x, y) => (y < 2 && x > 2 && x < 6 ? '#8a5a34' : '#b07a48')), { })] };
    case 'basket':
      return { hand: 'left', boxes: [box(-8.6, -6, -3, 5, 4, 7, tex(5, 4, (x, y) => ((x + y) % 2 ? '#a8713c' : '#86562b')), { t: tex(5, 5, (x, y) => ((x * y) % 3 ? '#c21f2c' : '#2c8a4d')) })] };
    case 'accordion':
      return { hand: 'both', boxes: [box(-5, 2, 3, 3, 8, 4, tex(3, 8, (x, y) => (x === 1 && y % 2 ? '#f6f3ea' : '#8c1220'))), box(-2, 2.5, 3, 4, 7, 3.6, tex(4, 7, (x) => (x % 2 ? '#26232c' : '#d8d2c4'))), box(2, 2, 3, 3, 8, 4, tex(3, 8, (x, y) => (x === 1 && y % 2 ? '#f6f3ea' : '#8c1220')))] };
    case 'bell':
      return { hand: 'right', boxes: [box(4.3, -4.5, -1.7, 3.6, 4, 3.6, t('#f2c14e', 3, 3))] };
    case 'balloon':
      return { hand: 'left', boxes: [] };
  }
}

/** Four-legged neighbours. `step` is the walking phase, `wag` the tail. */
export const animal = memo((kind: 'dog' | 'cat' | 'deer' | 'fox', seed: number): ((step: number, wag: number, sit?: boolean) => Box[]) => {
  const r = random(seed);
  const coat = { dog: ['#a8713c', '#e8dcc4', '#3a2f2a', '#c99544'], cat: ['#2a2730', '#d08a3e', '#b9b4ac'], deer: ['#8a5a34'], fox: ['#d0662a'] }[kind];
  const c = coat[Math.floor(r() * coat.length)];
  const [L, H, W, len] = { dog: [5, 6, 5, 11], cat: [3.5, 4, 3.6, 8], deer: [12, 9, 7, 16], fox: [4, 5, 4.4, 10] }[kind];
  const fur = tex(6, 6, (_x, y) => (kind === 'fox' && y > 4 ? '#f6f3ea' : c), 0.1);
  const legT = tex(2, 5, (_x, y) => (y > 3 ? tint(c, 0.6) : c));
  const headW = kind === 'deer' ? 5.5 : W + 1;
  const face = tex(6, 6, (x, y) => (y === 2 && (x === 1 || x === 4) ? '#17151a' : y > 3 && x > 1 && x < 4 ? '#f0e6d4' : c), 0.06);
  const nose = tex(2, 2, (_x, y) => (y ? '#f0e6d4' : kind === 'deer' && seed % 2 ? '#ff4438' : '#17151a'), 0.02);
  const collar = tex(6, 2, kind === 'cat' ? '#3a6fc0' : '#c21f2c');
  const horn = tex(1, 3, '#d9c39a');
  const ear = tex(2, 2, tint(c, 0.75));
  return (step, wag, sit = false) => {
    const swing = Math.sin(step) * 0.6;
    const y = sit ? 1.5 : L;
    const hy = y + H * (kind === 'deer' ? 1.35 : 0.7);
    const z = len / 2;
    const out: Box[] = [
      { x: -W / 2, y, z: -z, w: W, h: H, d: len, f: fur },
      { x: -headW / 2, y: hy, z: z - 2, w: headW, h: H * 0.85, d: headW, f: face, s: fur, b: fur, t: fur },
      { x: -1.2, y: hy + 0.6, z: z - 2 + headW, w: 2.4, h: 2, d: 1.8, f: nose, t: fur },
      { x: -W / 2 - 0.3, y: y + H * 0.55, z: z - 2.6, w: W + 0.6, h: 1.6, d: 2, f: collar },
      { x: -0.8, y: y + H - 1.5, z: -z - (kind === 'deer' ? 1.5 : 4), w: 1.6, h: 1.6, d: kind === 'deer' ? 2 : 5, f: fur },
    ];
    out[4].x += Math.sin(wag) * 1.4;
    for (const s of [-1, 1]) {
      out.push({ x: s * (headW / 2 - 0.9) - 0.9, y: hy + H * 0.85, z: z - 0.5, w: 1.8, h: kind === 'dog' ? 1.4 : 2.4, d: 1.4, f: ear });
      if (kind === 'deer') out.push({ x: s * 2 - 0.5, y: hy + H * 0.85, z: z, w: 1, h: 7, d: 1, f: horn }, { x: s > 0 ? 2 : -4.5, y: hy + H * 0.85 + 4, z, w: 2.5, h: 1, d: 1, f: horn });
      if (!sit)
        for (const e of [-1, 1]) out.push({ x: s * (W / 2 - 1) - 1, y: 0, z: e * (z - 1.6) - 1, w: 2, h: L + 0.5, d: 2, f: legT, rx: swing * s * e, px: s * (W / 2 - 1), py: L, pz: e * (z - 1.6) });
    }
    return out;
  };
});

import { memo, random, tex, tint, type Bodies, type Box, type Part, type Tex } from './voxel';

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
  lean: number; // the back, forward
  sit: boolean;
}
export const rest = (): Pose => ({ la: 0, ra: 0, lo: 0.06, ro: 0.06, le: 0.12, re: 0.12, ll: 0, rl: 0, lk: 0, rk: 0, head: 0, nod: 0, up: 0, low: 0, flap: 0, lean: 0, sit: false });
export enum Face { calm, blink, talk, smile, cross }

const part = (t: Tex, from: number, h: number): Tex => ({ ...t, v: t.v + from, h });
enum Bone { body, head, armL, handL, armR, handR, legL, footL, legR, footR, scarf, skirt }

export type Held = 'gift' | 'lantern' | 'book' | 'cane' | 'mug' | 'shovel' | 'sack' | 'basket' | 'accordion' | 'letter' | 'snow';
export type Hat = 'beanie' | 'santa' | 'elf' | 'top' | 'muffs' | 'hood' | 'antlers' | 'flat' | 'none' | 'chef';

export interface Look {
  kid?: boolean; hat?: Hat; beard?: boolean; skirt?: boolean; coat?: string; santa?: boolean; elf?: boolean; apron?: boolean; old?: boolean;
}

const SKIN = ['#f3c9a5', '#e8b48c', '#d99e73', '#c08457', '#a06a42', '#7d4e2f', '#5f3a24', '#f7d7bd'];
const HAIR = ['#2a1c14', '#4a2f1c', '#6e4524', '#94602c', '#c99544', '#e4c376', '#b34a22', '#17151a'];
const COAT = ['#b3262f', '#1f6f4a', '#2b5fa8', '#c9852b', '#7a3f91', '#1f7f86', '#d2577a', '#5b6b7d', '#8a4b2a', '#e0dccf', '#364a8a', '#a8b13a'];
const WOOL = ['#d9333f', '#f0ead8', '#2f8f5b', '#f2b43c', '#4a86d0', '#8d55a8', '#e67f9d', '#39465c'];
const LEGS = ['#2b3550', '#3a3230', '#4d5a6e', '#59402c', '#27303b', '#5b5446'];

export interface Person {
  scale: number;
  parts: Part[];
  look: Look;
  belly: number;
  skirt: boolean;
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

  // Strands of hair: a fixed scatter, so it costs no random numbers and nobody changes.
  const strand = (x: number, y: number) => ((x * 5 + (y >> 2) * 3 + seed) % 7 === 0 ? tint(hair, 1.22) : (x + ((y + seed) >> 1)) % 4 === 0 ? tint(hair, 0.8) : hair);
  const old = look.old || look.santa;
  const cheek = hex2(skin, '#e8636a', freckles ? 0.45 : 0.3); // cold cheeks

  // Sixteen by sixteen, five moods side by side. What matters is two pixels thick, to survive being small.
  const faces = tex(80, 16, (along, y) => {
    const [x, mood] = [along % 16, Math.floor(along / 16) as Face];
    const m = x < 8 ? x : 15 - x; // counted from the nearer edge
    // Brows: lifted for a smile, pulled down in the middle when cross. They show through any fringe.
    const brow = mood === Face.cross ? (m < 4 ? 5 : 6) : mood === Face.smile ? 5 : 6;
    if (m > 1 && m < 6 && (y === brow || (mood === Face.cross && y === brow + 1 && m > 2))) return tint(hair, old ? 0.78 : 0.62);
    const jag = (x * 3 + seed) % 5 < 2 ? 1 : 0;
    if (y < 4 + jag || (y < 5 + jag && [x < 6, x > 9, m < 4, x % 6 < 3][fringe])) return strand(x, y);
    if (long && y < 14 && m < 2) return strand(x, y);
    if (glasses && (((y === 7 || y === 10) && m > 0 && m < 7) || (y > 7 && y < 10 && (m === 1 || m === 6)) || (y === 8 && m === 7))) return '#2b2b30';
    if (y > 7 && y < 10 && m > 1 && m < 6) {
      if (mood === Face.blink) return tint(skin, y === 9 ? 0.55 : 0.92);
      if (m < 4) return y === 8 ? '#ffffff' : '#e6e2e0';
      // Both eyes catch the light from the same side.
      if (y === 8 && x === (x < 8 ? 4 : 10)) return tint(eye, 1.7);
      return y === 9 && m === 5 ? tint(eye, 0.45) : eye;
    }
    // The mouth
    const mid = x > 5 && x < 10;
    if (mood === Face.talk && x > 4 && x < 11) {
      if (y === 12) return mid ? '#f4ece4' : '#5a1720';
      if (y === 13) return '#5a1720';
      if (y === 14 && mid) return '#c4505a';
    }
    if (mood === Face.smile) {
      if ((y === 11 && (m === 4)) || (y === 12 && (m === 4 || m === 5))) return tint(skin, 0.5);
      if (y === 12 && mid) return '#fff6ee';
      if (y === 13 && mid) return tint(skin, 0.5);
    }
    if (mood === Face.cross && ((y === 12 && mid) || (y === 13 && (x === 5 || x === 10)))) return tint(skin, 0.45);
    if ((mood === Face.calm || mood === Face.blink) && mid) {
      if (y === 12) return tint(lips, 0.86);
      if (y === 13 && x > 6 && x < 9) return lips;
    }
    if (beard) {
      if (y === 11 && x > 4 && x < 11) return strand(x, y);
      if (y > 11 || (y > 9 && m < 3)) return strand(x, y);
    }
    if (y === 11 && (x === 7 || x === 8)) return tint(skin, 0.78); // under the nose
    if ((y === 9 || y === 10) && x === 8) return tint(skin, 0.89);
    if ((y === 9 || y === 10) && x === 7) return tint(skin, 1.05);
    if (freckles && ((y === 10 && (m === 3 || m === 5)) || (y === 11 && m === 4))) return tint(skin, 0.74);
    if ((y === 10 || y === 11) && m > 0 && m < 4) return cheek;
    if (old && ((y === 10 && m > 2 && m < 5) || (y === 5 && mid))) return tint(skin, 0.86);
    return m === 0 || y === 15 ? tint(skin, 0.93) : skin;
  }, 0.025);
  const headSide = tex(16, 16, (x, y) => {
    if (y < 6 || (long && x > 5) || (x > 9 && y < 12)) return strand(x, y);
    if (!long && x > 6 && x < 10 && y > 7 && y < 11) return x === 8 && y === 9 ? tint(skin, 0.68) : tint(skin, 0.86); // an ear
    return beard && y > 11 && x < 6 ? strand(x, y) : skin;
  }, 0.035);
  const headBack = tex(16, 16, (x, y) => (y < (long ? 16 : 12) - ((x + seed) % 3 === 0 ? 1 : 0) ? strand(x, y) : skin), 0.04);
  const crown = tex(16, 16, (x, y) => strand(x, Math.abs(y - 8) + (x >> 2)), 0.05);

  // Coats: buttons and belt, a knitted yoke, stripes, a check, or a zip.
  const style = look.santa || look.elf ? 0 : Math.floor(r() * 5);
  const trim = look.santa ? '#f6f3ea' : look.elf ? '#f2c14e' : wool;
  const [dark, shade] = [tint(coat, 0.7), tint(coat, 0.86)];
  const fur = (x: number, y: number) => ((x * 3 + y * 5) % 7 < 2 ? tint(trim, 0.9) : trim);
  /** `W` pixels wide: 16 for the front and back, 8 for the sides. */
  const cloth = (X: number, Y: number, W: number, front: boolean) => {
    const [x, y] = [X >> 1, Y >> 1];
    if (look.apron && front) {
      if (Y < 6 && (X === 3 || X === 12)) return '#d8d2c4';
      if (X > 1 && X < 14 && Y > 5) {
        if (Y > 14 && Y < 20 && X > 4 && X < 11 && (Y === 15 || X === 5 || X === 10 || Y === 19)) return '#c9c1b0';
        return Y === 6 || Y === 7 || X === 2 || X === 13 ? '#d8d2c4' : '#f4efe2';
      }
    }
    if (Y > 21) return look.santa ? fur(X, Y) : Y === 22 && X % 2 ? shade : dark;
    // Collar
    if (front && Y < 4 && Math.abs(X - 7.5) < 4 - Y) return look.santa ? fur(X, Y) : '#e9e2d4';
    if (front && Y < 6 && Math.abs(Math.abs(X - 7.5) - (4.5 - Y)) < 1) return dark;
    if (!front && Y < 2 && W === 16) return dark;
    const seam = X === 0 || X === W - 1;
    if (style === 0) {
      if (y === 8) {
        if (front && X > 5 && X < 10) return X === 6 || X === 9 || Y === 17 ? '#f2c14e' : '#2a2224';
        return Y === 16 ? '#3a3034' : '#241d1f';
      }
      if (front && x > 2 && x < 5) {
        if (look.santa) return fur(X, Y);
        if ((X === 7 || X === 8) && Y % 6 > 3) return Y % 6 === 4 && X === 7 ? '#fff0b0' : '#f2c14e';
        return X === 6 || X === 9 ? dark : shade;
      }
    }
    if (style === 1 && Y > 3 && Y < 14) {
      if (Y < 6 || Y > 11) return (X + Y) % 4 === 0 ? tint(trim, 0.82) : trim;
      if (Y === 8 || Y === 9) return (X >> 1) % 2 ? trim : coat;
      return Math.abs((X % 4) - 1.5) < 1 === (Y < 8) ? trim : coat;
    }
    if (style === 2 && Y % 8 > 3) return Y % 8 === 4 || (X + Y) % 2 === 0 ? tint(trim, 0.86) : trim;
    if (style === 3) {
      const [across, down] = [X % 8 < 2, Y % 8 < 2];
      if (across || down) return across && down ? trim : dark;
      if (X % 8 === 5 || Y % 8 === 5) return tint(coat, 1.18);
    }
    if (style === 4) {
      if (front) {
        if (X === 7) return Y % 2 ? '#c9ced6' : dark; // the zip
        if (X === 8) return Y % 2 ? dark : '#c9ced6';
        if ((X > 0 && X < 6) || (X > 9 && X < 15)) {
          if (Y === 15) return dark;
          if (Y === 16 || Y === 17) return X === 3 || X === 12 ? trim : shade;
        }
      } else if (Y === 6) return dark;
    }
    if (seam) return shade;
    return (Y === 14 && style !== 1 && !front) || (X % 4 === 1 && Y % 4 === 1) ? shade : coat;
  };
  const bodyF = tex(16, 24, (x, y) => cloth(x, y, 16, true), 0.05);
  const bodyB = tex(16, 24, (x, y) => cloth(x, y, 16, false), 0.05);
  const bodyS = tex(8, 24, (x, y) => cloth(x, y, 8, false), 0.05);
  const mitten = look.santa ? '#26252b' : wool;
  const arm = tex(8, 24, (x, y) => {
    if (y > 19) return y === 23 || x === 0 ? tint(mitten, 0.8) : x === 5 && y < 23 ? tint(mitten, 0.7) : y === 21 && x % 2 ? tint(mitten, 1.15) : mitten;
    if (y > 17) return look.santa || look.elf ? fur(x, y) : x % 2 ? tint(coat, 0.62) : tint(coat, 0.78); // the cuff
    if (style === 2 && y % 8 > 3) return y % 8 === 4 ? tint(trim, 0.86) : trim;
    if (style === 1 && y > 5 && y < 9) return y === 7 && x % 2 ? coat : trim;
    return x === 0 || x === 7 ? shade : y === 11 && x % 3 === 1 ? dark : coat;
  }, 0.05);
  const stitched = tint(legs, 0.8);
  const leg = tex(8, 24, (x, y) => {
    if (y > 17) {
      if (y === 23) return tint(boots, 0.6);
      if (x > 2 && x < 5 && y % 2 === 0) return tint(boots, 1.9); // laces
      return y === 22 ? tint(boots, 1.25) : x === 0 || x === 7 ? tint(boots, 0.82) : boots;
    }
    if (y > 15) return look.santa ? fur(x, y) : y === 16 && x % 2 ? tint(boots, 1.8) : tint(boots, 1.5);
    if (look.elf && y % 6 < 2) return '#f0ead8';
    return x === 0 || x === 7 || (x === 4 && y > 2) ? stitched : y === 7 && x > 1 && x < 6 ? tint(legs, 1.14) : legs;
  }, 0.05);
  const sole = tex(8, 8, (x, y) => (y % 3 === 1 && x > 0 && x < 7 ? tint(boots, 0.6) : tint(boots, 0.9)));
  const top = tex(16, 8, (x, y) => (x > 4 && x < 11 && y > 1 && y < 6 ? dark : coat), 0.05);
  const knit = (x: number, y: number) => ((x + (y % 4 < 2 ? y % 4 : 3 - (y % 4))) % 8 < 4 ? (x % 2 ? tint(wool, 0.92) : wool) : x % 2 ? tint(wool, 0.66) : tint(wool, 0.74));
  const scarf = tex(18, 6, knit, 0.04);
  const tail = tex(6, 14, (x, y) => (y > 11 ? (x % 2 ? tint(wool, 0.55) : trim) : y === 9 || y === 10 ? tint(wool, 1.1) : knit(x, y)), 0.04);
  const scarfOn = !look.santa && !look.elf && r() < 0.75;
  const cap = hats(hat, look.santa ? '#c21f2c' : look.elf ? '#2c8a4d' : wool, coat);
  const skirtT = tex(20, 16, (x, y) => (y > 13 ? (y === 14 && x % 2 ? tint(trim, 0.85) : trim) : (x + (y >> 2)) % 5 === 0 ? tint(coat, 0.72) : (x + (y >> 2)) % 5 === 1 ? tint(coat, 1.14) : y === 0 ? dark : coat), 0.05);
  const belly = look.santa ? 1.2 : 0;

  const [armTop, armEnd, legTop, legEnd] = [part(arm, 0, 12), part(arm, 12, 12), part(leg, 0, 12), part(leg, 12, 12)];

  // Every box is measured from the joint it turns on.
  const parts: Part[] = [];
  const put = (bone: Bone, box: Box, face = false) => parts.push({ bone, box, face });
  put(Bone.head, { x: -4, y: 0, z: -4, w: 8, h: 8, d: 8, f: { ...faces, w: 16 }, b: headBack, s: headSide, t: crown }, true);
  put(Bone.body, { x: -4 - belly, y: 0, z: -2 - belly, w: 8 + belly * 2, h: 12, d: 4 + belly * 2, f: bodyF, b: bodyB, s: bodyS, t: top });
  for (const left of [true, false]) {
    put(left ? Bone.armL : Bone.armR, { x: -2, y: -5.3, z: -2, w: 4, h: 7.3, d: 4, f: armTop, t: top });
    put(left ? Bone.handL : Bone.handR, { x: -1.95, y: -5.5, z: -1.95, w: 3.9, h: 6, d: 3.9, f: armEnd, t: top });
    const lx = left ? -2 : -1.9;
    put(left ? Bone.legL : Bone.legR, { x: lx, y: -6.4, z: -2, w: 3.9, h: 6.8, d: 4, f: legTop });
    put(left ? Bone.footL : Bone.footR, { x: lx + 0.05, y: -6, z: -1.95, w: 3.8, h: 6.3, d: 3.9, f: legEnd, t: sole });
  }
  if (skirt) put(Bone.skirt, { x: -4.5, y: -7, z: -3, w: 9, h: 7, d: 6, f: skirtT });
  if (scarfOn) {
    // Low enough that the chin shows: any higher and the head looks sunk into the shoulders.
    put(Bone.body, { x: -4.5, y: 9.8, z: -2.9, w: 9, h: 2.5, d: 5.9, f: scarf });
    put(Bone.scarf, { x: -1.3, y: -7, z: -0.5, w: 2.6, h: 7, d: 1, f: tail });
  }
  if (beard && (look.santa || look.old)) put(Bone.head, { x: -3, y: -4, z: 3, w: 6, h: 5, d: 2, f: crown });
  for (const b of cap) put(Bone.head, b);
  return { scale: look.kid ? 0.68 + r() * 0.1 : 0.94 + r() * 0.12, parts, look, belly, skirt };
});

/** Put a body in a pose at (x, z), `s` in size, turned by `yaw`, `lift` off the ground. */
export function strike(bodies: Bodies, who: number, body: Person, p: Pose, x: number, z: number, s: number, yaw: number, lift = 0) {
  const m = bodies.bones;
  const from = bodies.at(who);
  const cy = Math.cos(yaw) * s, sy = Math.sin(yaw) * s;
  /** Turned by ry, then rx, then rz, about a joint at (jx, jy, jz). */
  const set = (bone: Bone, ry: number, rx: number, rz: number, jx: number, jy: number, jz: number, size = 1) => {
    const ca = Math.cos(ry), sa = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx), cz = Math.cos(rz), sz = Math.sin(rz);
    const o = from + bone * 12;
    const Y = sa * sx, Z = -sa * cx;
    const ax = (ca * cz - Y * sz) * size, ay = (ca * sz + Y * cz) * size, az = Z * size;
    const bx = -cx * sz * size, by = cx * cz * size, bz = sx * size;
    const y2 = -ca * sx, z2 = ca * cx;
    const dx = (sa * cz - y2 * sz) * size, dy = (sa * sz + y2 * cz) * size, dz = z2 * size;
    m[o] = ax * cy + az * sy; m[o + 1] = bx * cy + bz * sy; m[o + 2] = dx * cy + dz * sy; m[o + 3] = x + jx * cy + jz * sy;
    m[o + 4] = ay * s; m[o + 5] = by * s; m[o + 6] = dy * s; m[o + 7] = lift + jy * s;
    m[o + 8] = -ax * sy + az * cy; m[o + 9] = -bx * sy + bz * cy; m[o + 10] = -dx * sy + dz * cy; m[o + 11] = z - jx * sy + jz * cy;
  };
  const low = Math.min(6, Math.max(0, p.low));
  const bend = p.sit ? 0 : Math.acos(1 - low / 12);
  const thigh = (left: boolean) => (p.sit ? -1.4 + (left ? p.ll : p.rl) : (left ? p.ll : p.rl) - bend);
  const knees = (left: boolean) => (p.sit ? 1.4 + (left ? p.lk : p.rk) : (left ? p.lk : p.rk) + bend * 2);
  // How far a leg reaches down, to the lowest corner of its boot.
  const reach = (left: boolean) => {
    const shin = thigh(left) + knees(left);
    return 6 * Math.cos(thigh(left)) + 6 * Math.cos(shin) + 1.9 * Math.abs(Math.sin(shin));
  };
  // Standing, the hips sit as high as the longer leg holds them, so nobody floats or sinks.
  const hip = (p.sit ? 6 : Math.max(reach(true), reach(false))) + p.up;
  const cl = Math.cos(p.lean), sl = Math.sin(p.lean);
  set(Bone.body, 0, p.lean, 0, 0, hip, 0);
  set(Bone.head, p.head, p.nod + p.lean * 0.3, 0, 0, hip + 12 * cl, 12 * sl);
  set(Bone.scarf, 0, -0.12 - Math.abs(p.flap) * 0.7 + p.lean, p.flap * 0.5, 2.3, hip + 10.4 * cl - 2.7 * sl, 2.7 * cl + 10.4 * sl);
  set(Bone.skirt, 0, p.flap * 0.18, 0, 0, hip + 1, 0, body.skirt && !p.sit ? 1 : 0);
  for (const left of [true, false]) {
    const side = left ? -1 : 1;
    const [rx, rz, e] = left ? [p.la, -p.lo, p.le] : [p.ra, p.ro, p.re];
    const [jx, jy, jz] = [side * (6 + body.belly), hip + 10 * cl, 10 * sl];
    set(left ? Bone.armL : Bone.armR, 0, rx, rz, jx, jy, jz);
    const down = 5 * Math.cos(rx);
    set(left ? Bone.handL : Bone.handR, 0, rx - e, rz, jx + down * Math.sin(rz), jy - down * Math.cos(rz), jz - 5 * Math.sin(rx));
    const swing = thigh(left);
    set(left ? Bone.legL : Bone.legR, 0, swing, 0, side * 2, hip, 0);
    set(left ? Bone.footL : Bone.footR, 0, swing + knees(left), 0, side * 2, hip - 6 * Math.cos(swing), -6 * Math.sin(swing));
  }
}

/** What someone holds, and the bone it goes with. */
export const thing = memo((kind: Held, seed: number): { bone: number; boxes: Box[] } => {
  const { hand, boxes } = holds(kind, random(seed));
  if (hand === 'both') return { bone: Bone.body, boxes };
  const side = hand === 'left' ? -1 : 1;
  return { bone: side < 0 ? Bone.handL : Bone.handR, boxes: boxes.map((b) => ({ ...b, x: b.x - side * 6, y: b.y - 5 })) };
});

function hex2(a: string, b: string, k: number) {
  const n = (c: string, i: number) => parseInt(c.slice(i, i + 2), 16);
  return `#${[1, 3, 5].map((i) => Math.round(n(a, i) * (1 - k) + n(b, i) * k).toString(16).padStart(2, '0')).join('')}`;
}

/** Hats, measured from the neck. */
function hats(kind: Hat, wool: string, coat: string): Box[] {
  // Felt and wool: fine ribs, so a flat colour still looks made of something. Sizes are in units.
  const t = (c: string, w = 8, h = 4) => tex(w * 2, h * 2, (x, y) => (x % 3 === 0 ? tint(c, 0.9) : y === h * 2 - 1 ? tint(c, 0.78) : c), 0.06);
  const fluff = (c: string, w: number, h: number) => tex(w * 2, h * 2, (x, y) => ((x * 3 + y * 5) % 7 < 2 ? tint(c, 0.88) : c), 0.08);
  const brim = (c: string): Box => ({ x: -4.6, y: 5.6, z: -4.6, w: 9.2, h: 2.2, d: 9.2, f: fluff(c, 9, 2) });
  const white = '#f6f3ea';
  switch (kind) {
    case 'beanie': {
      const knit = tex(16, 8, (x, y) => (y === 2 || y === 3 ? (y === 3 || x % 4 < 2 ? white : wool) : y === 4 && x % 4 > 1 ? white : y > 5 ? (x % 2 ? tint(wool, 0.74) : tint(wool, 0.9)) : x % 2 ? tint(wool, 0.9) : wool), 0.04);
      return [{ x: -4.4, y: 6, z: -4.4, w: 8.8, h: 4, d: 8.8, f: knit, t: t(wool, 8, 8) }, { x: -1.5, y: 10, z: -1.5, w: 3, h: 3, d: 3, f: fluff(white, 3, 3) }];
    }
    case 'santa':
      return [brim(white), { x: -4, y: 7.8, z: -4, w: 8, h: 3, d: 8, f: t('#c21f2c') }, { x: -2, y: 10.8, z: -2.5, w: 5, h: 2.5, d: 5, f: t('#c21f2c') }, { x: 2.5, y: 10, z: -1.5, w: 3, h: 3, d: 3, f: fluff(white, 3, 3) }];
    case 'elf':
      return [brim('#f2c14e'), { x: -3.6, y: 7.8, z: -3.6, w: 7.2, h: 3, d: 7.2, f: t('#2c8a4d') }, { x: -2, y: 10.8, z: -2, w: 4, h: 3, d: 4, f: t('#2c8a4d') }, { x: -1, y: 13.8, z: -1, w: 2, h: 2, d: 2, f: fluff('#ffd86b', 2, 2) }];
    case 'top': {
      const band = tex(12, 12, (x, y) => (y === 8 || y === 9 ? (x > 3 && x < 6 ? '#f2c14e' : '#c21f2c') : y === 0 || x === 2 ? '#3a3644' : '#26232c'));
      return [{ x: -5.5, y: 7, z: -5.5, w: 11, h: 1.2, d: 11, f: t('#26232c', 11, 1) }, { x: -3.4, y: 8.2, z: -3.4, w: 6.8, h: 6, d: 6.8, f: band, t: t('#322e3a', 6, 6) }];
    }
    case 'muffs':
      return [{ x: -5.6, y: 2.5, z: -1.8, w: 1.8, h: 3.6, d: 3.6, f: fluff(wool, 3, 3) }, { x: 3.8, y: 2.5, z: -1.8, w: 1.8, h: 3.6, d: 3.6, f: fluff(wool, 3, 3) }, { x: -4.6, y: 8, z: -0.8, w: 9.2, h: 1, d: 1.6, f: t('#3a3640', 9, 1) }];
    case 'hood': {
      const c = t(coat, 9, 9);
      return [{ x: -4.7, y: 7, z: -4.7, w: 9.4, h: 2, d: 9.2, f: fluff('#e9e2d4', 9, 2), t: c, s: c, b: c }, { x: -4.7, y: 0, z: -4.9, w: 9.4, h: 7.4, d: 5, f: c }];
    }
    case 'antlers': {
      const horn = t('#7a5230', 2, 4);
      const side = (s: number): Box[] => [{ x: s * 3 - 0.6, y: 8, z: -0.6, w: 1.2, h: 5, d: 1.2, f: horn }, { x: s > 0 ? 3 : -5.6, y: 10, z: -0.6, w: 2.6, h: 1.2, d: 1.2, f: horn }];
      return [{ x: -4.5, y: 7.4, z: -1, w: 9, h: 1, d: 2, f: t('#c21f2c', 9, 1) }, ...side(-1), ...side(1)];
    }
    case 'flat': {
      const tweed = tex(18, 6, (x, y) => ((x + y * 2) % 4 === 0 ? '#86786a' : (x * 3 + y) % 5 === 0 ? '#574c40' : y === 5 ? '#4c4338' : '#6d6152'));
      return [{ x: -4.5, y: 7, z: -4.5, w: 9, h: 2.4, d: 9, f: tweed }, { x: -3.5, y: 6.8, z: 4, w: 7, h: 1, d: 2.4, f: t('#5a5044', 7, 1) }];
    }
    case 'chef':
      return [{ x: -4.2, y: 7, z: -4.2, w: 8.4, h: 3, d: 8.4, f: t(white) }, { x: -5, y: 10, z: -5, w: 10, h: 4, d: 10, f: fluff(white, 10, 4) }];
    default:
      return [];
  }
}

/** Things to carry, measured from the hip. */
function holds(kind: Held, r: () => number): { hand: 'left' | 'right' | 'both'; boxes: Box[] } {
  const t = (c: string, w = 4, h = 4) => tex(w * 2, h * 2, c);
  /** Painted at twice the size; `x` and `y` may be halves. */
  const fine = (w: number, h: number, paint: (x: number, y: number) => string, rough = 0.07) => tex(w * 2, h * 2, (x, y) => paint(x / 2, y / 2), rough);
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, f: Tex, more: Partial<Box> = {}): Box => ({ x, y, z, w, h, d, f, ...more });
  switch (kind) {
    case 'gift': {
      const [paper, ribbon] = [['#c21f2c', '#ffd86b'], ['#2c8a4d', '#f6f3ea'], ['#3a6fc0', '#f6f3ea'], ['#f0ead8', '#c21f2c'], ['#8d55a8', '#ffd86b']][Math.floor(r() * 5)];
      const wrap = fine(7, 6, (x, y) => (Math.abs(x - 3.25) < 0.7 || Math.abs(y - 2.25) < 0.7 ? (x === 3 || y === 2 ? ribbon : tint(ribbon, 0.82)) : (x * 2 + y * 2) % 4 ? paper : tint(paper, 0.84)));
      return { hand: 'both', boxes: [box(-4, 3, 4, 8, 6, 6, wrap), box(-1.5, 9, 6, 3, 1.6, 2, t(ribbon, 3, 2))] };
    }
    case 'lantern':
      // Hangs from the hand by its handle.
      return { hand: 'right', boxes: [box(4.2, -5.4, -1.8, 3.6, 5, 3.6, fine(3, 4, (x, y) => (y < 0.5 || y >= 3.5 || x === 0 || x === 2.5 || y === 1 ? '#3a3230' : x > 0.5 && x < 2 && y > 1.5 && y < 3 ? '#fff3c0' : '#ffd86b'), 0.02), { glow: true }), box(5.4, -0.6, -0.4, 1.2, 1.2, 0.8, t('#3a3230', 1, 1))] };
    case 'book':
      return { hand: 'both', boxes: [box(-4, 5, 5, 8, 5.5, 1, fine(8, 5, (x, y) => (x < 1 || x >= 7 ? '#8c1220' : y === 1 && x > 2 && x < 5.5 ? '#f2c14e' : '#a82432')), { t: fine(8, 1, (x) => (x === 4 ? '#8c1220' : (x * 2) % 2 ? '#e8dcc0' : '#f8efdc')) })] };
    case 'cane':
      return { hand: 'right', boxes: [box(5.2, -12.6, -0.8, 1.6, 13.6, 1.6, tex(2, 16, (x, y) => ((y + x) % 4 < 2 ? '#d9333f' : '#fff6ee'))), box(5.2, 0.4, 0.6, 1.6, 1.6, 3, t('#fff6ee', 2, 2))] };
    case 'mug':
      return { hand: 'right', boxes: [box(4.3, -1.6, 1.2, 3.4, 3.4, 3.4, fine(3, 3, (x, y) => (y < 0.5 ? '#ffffff' : y === 1.5 ? '#d9333f' : x === 0 ? '#d8d2c0' : '#f0ead8')), { t: fine(3, 3, (x, y) => (x < 0.5 || y < 0.5 || x >= 2.5 || y >= 2.5 ? '#f0ead8' : x === 1 && y === 1.5 ? '#f4efe2' : '#6b3a1e')) })] };
    case 'shovel':
      return { hand: 'right', boxes: [box(5.3, -12, 0.5, 1.4, 20, 1.4, fine(1, 8, (x, y) => (y % 3 === 0 && x ? '#73482a' : '#8a5a34'))), box(3.4, -17, 0, 5.4, 6, 1.4, fine(5, 5, (x, y) => (y < 0.5 ? '#6d7d92' : y >= 4 ? '#eef4fa' : x === 2 ? '#b8c6d8' : '#9fb0c4')))] };
    case 'sack':
      return { hand: 'both', boxes: [box(-5, 1, -10, 10, 11, 8, fine(8, 8, (x, y) => (y < 2 && x > 2 && x < 6 ? (y === 1 ? '#f2c14e' : '#8a5a34') : (x * 2 + y * 2) % 5 === 0 ? '#9c6a3c' : '#b07a48')))] };
    case 'basket':
      return { hand: 'left', boxes: [box(-8.5, -4.6, -3, 5, 4, 7, fine(5, 4, (x, y) => (y < 0.5 ? '#c48c50' : (Math.floor(x * 2 / 2) + Math.floor(y * 2 / 2)) % 2 ? '#a8713c' : '#86562b')), { t: fine(5, 5, (x, y) => ((x * 2 * y * 2) % 7 < 3 ? '#c21f2c' : (x + y) % 2 > 1 ? '#f0ead8' : '#2c8a4d')) })] };
    case 'accordion': {
      const end = () => fine(3, 8, (x, y) => (x >= 1 && x < 2 && y % 1.5 < 0.5 ? '#f6f3ea' : x === 0 || y === 0 || y === 7.5 ? '#6a0c18' : '#8c1220'));
      return { hand: 'both', boxes: [box(-5, 2, 3, 3, 8, 4, end()), box(-2, 2.5, 3, 4, 7, 3.6, fine(4, 7, (x) => (x % 1 ? '#26232c' : x % 2 ? '#b4aea0' : '#d8d2c4'))), box(2, 2, 3, 3, 8, 4, end())] };
    }
    case 'letter':
      return { hand: 'right', boxes: [box(4.2, -2.4, 2, 5, 3.4, 0.7, fine(5, 3, (x, y) => (y < 1 && x >= 3.5 ? '#c21f2c' : Math.abs(y - 1.5 + Math.abs(x - 2.25) * 0.55) < 0.3 ? '#c9b99a' : '#f6f0e0')))] };
    case 'snow':
      return { hand: 'right', boxes: [box(4.7, -2.2, 1.4, 2.6, 2.6, 2.6, t('#ffffff', 2, 2))] };
  }
}

/** Four-legged neighbours. `step` is the walking phase, `wag` the tail. */
export const animal = memo((kind: 'dog' | 'cat' | 'deer' | 'fox', seed: number): ((step: number, wag: number, sit?: boolean) => Box[]) => {
  const r = random(seed);
  const coat = { dog: ['#a8713c', '#e8dcc4', '#3a2f2a', '#c99544'], cat: ['#2a2730', '#d08a3e', '#b9b4ac'], deer: ['#8a5a34'], fox: ['#d0662a'] }[kind];
  const c = coat[Math.floor(r() * coat.length)];
  const [L, H, W, len] = { dog: [5, 6, 5, 11], cat: [3.5, 4, 3.6, 8], deer: [12, 9, 7, 16], fox: [4, 5, 4.4, 10] }[kind];
  const hairs = (base: string) => (x: number, y: number) => ((x * 5 + (y >> 1) * 3) % 7 === 0 ? tint(base, 1.14) : (x * 3 + y) % 8 === 0 ? tint(base, 0.84) : base);
  const fur = tex(12, 12, (x, y) => (kind === 'fox' && y > 8 + (x % 3 === 0 ? 1 : 0) ? '#f6f3ea' : kind === 'deer' && y < 6 && (x * 7 + y * 5) % 23 === 0 ? '#d9b68a' : hairs(c)(x, y)), 0.08);
  const legT = tex(4, 10, (x, y) => (y > 7 ? tint(c, y > 8 && kind === 'deer' ? 0.35 : 0.6) : hairs(c)(x, y)));
  const headW = kind === 'deer' ? 5.5 : W + 1;
  const face = tex(12, 12, (x, y) => {
    const m = x < 6 ? x : 11 - x;
    if (y > 3 && y < 6 && m > 1 && m < 4) return y === 4 && x === (x < 6 ? 2 : 8) ? '#ffffff' : '#17151a';
    if (y > 7 && m > 2) return y === 11 ? '#d8cbb4' : '#f0e6d4';
    return hairs(c)(x, y);
  }, 0.05);
  const nose = tex(4, 4, (x, y) => (y > 1 ? (y === 3 && x > 0 && x < 3 ? '#8a3a3a' : '#f0e6d4') : kind === 'deer' && seed % 2 ? (x === 1 && !y ? '#ffb0a0' : '#ff4438') : x === 1 && !y ? '#4a4650' : '#17151a'), 0.02);
  const collar = tex(12, 4, (x, y) => (y > 0 && y < 3 && x % 4 === 1 ? '#f2c14e' : kind === 'cat' ? '#3a6fc0' : '#c21f2c'));
  const horn = tex(2, 6, (_x, y) => (y < 1 ? '#f0dfc0' : '#d9c39a'));
  const ear = tex(4, 4, (x, y) => (x > 0 && x < 3 && y > 1 ? tint(c, 0.55) : tint(c, 0.75)));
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

import { animal, person, rest, type Look, type Person, type Pose } from './people';
import { sled } from './town';
import { random } from './voxel';
import type { Box } from './voxel';

/** What everyone can feel: the time, the music and its beat, the wind, and where the mouse is. */
export interface Mood { t: number; dt: number; music: boolean; beat: number; wind: number; look: { x: number; z: number } | null }
/** Someone or something that moves. The village draws its boxes at (x, z), turned by `yaw`. */
export interface Actor {
  x: number; z: number; yaw: number; scale: number;
  /** Time of the last poke. */
  poked: number;
  /** Indoors. */
  away?: boolean;
  boxes: (m: Mood) => Box[];
  /** Musical notes and steam rise from here. */
  breath?: 'note' | 'steam';
  glow?: number;
}
export interface Ball { x: number; y: number; z: number; vx: number; vy: number; vz: number }
/** A front door. Whoever uses it sets `open`, which falls shut by itself. */
export interface Door { x: number; z: number; open: number }

const TAU = Math.PI * 2;
const ease = (a: number, b: number, k: number) => a + (b - a) * Math.min(1, k);
type Act = (p: Pose, m: Mood, a: Actor) => void;
type Moving = { [K in keyof Pose as Pose[K] extends number ? K : never]: number };

/** A person with something to do. Everybody blinks, breathes, notices the mouse and jumps when poked. */
function someone(who: Person, x: number, z: number, yaw: number, act: Act, seed: number): Actor {
  const off = (seed * 1.37) % 9;
  const now = rest();
  let begun = false;
  const a: Actor = {
    x, z, yaw, scale: who.scale, poked: -9,
    boxes(m) {
      const p = rest();
      p.blink = (m.t + off) % (2.8 + (off % 2)) < 0.14;
      p.la = p.ra = Math.sin(m.t * 1.6 + off) * 0.05;
      p.low = 0.18 + Math.sin(m.t * 1.6 + off) * 0.18; // breathing
      p.flap = m.wind * (0.6 + 0.4 * Math.sin(m.t * 5 + off));
      act(p, m, a);
      if (m.look && Math.abs(m.look.x - a.x) < 60) {
        const to = Math.atan2(m.look.x - a.x, 26) - Math.atan2(Math.sin(a.yaw), Math.cos(a.yaw));
        if (Math.abs(to) < 1.7) p.head = Math.max(-1.15, Math.min(1.15, to));
      }
      const since = m.t - a.poked;
      if (since < 1.25) {
        // Crouch, leap, land
        [p.la, p.ra, p.lo, p.ro, p.le, p.re, p.ll, p.rl] = [0, 0, 0.2, 0.2, 0.3, 0.3, 0, 0];
        if (since < 0.16) p.low = 4;
        else if (since < 0.86) {
          p.up = Math.sin(((since - 0.16) / 0.7) * Math.PI) * 13;
          [p.lo, p.ro, p.le, p.re, p.lk, p.rk, p.low] = [2.7, 2.7, 0, 0, 0.9, 0.9, 0];
          p.sing = true;
        } else if (since < 1.02) p.low = 3.4;
      }
      // Nobody snaps from one position to the next.
      const k = begun && m.dt ? 1 - Math.exp(-m.dt * (since < 1.25 ? 26 : 13)) : 1;
      begun = true;
      const [from, to] = [now as Moving, p as Moving];
      for (const key in from) if (typeof from[key as keyof Moving] === 'number') from[key as keyof Moving] += (to[key as keyof Moving] - from[key as keyof Moving]) * k;
      [now.sit, now.sing, now.blink] = [p.sit, p.sing, p.blink];
      return who.boxes(now);
    },
  };
  if (who.look.held === 'mug') a.breath = 'steam';
  if (who.look.held === 'lantern') a.glow = 14;
  return a;
}

/** One step of a walk: heel to toe, knees lifting, arms swinging against the legs. */
function walk(p: Pose, step: number, stride: number) {
  const [s, c] = [Math.sin(step), Math.cos(step)];
  [p.ll, p.rl] = [s * stride, -s * stride];
  // The leg coming forward is the one that bends.
  [p.lk, p.rk] = [Math.max(0, -c) * stride * 1.7, Math.max(0, c) * stride * 1.7];
  [p.la, p.ra] = [-s * stride * 0.85, s * stride * 0.85];
  [p.le, p.re] = [0.3 + Math.max(0, s) * 0.5, 0.3 + Math.max(0, -s) * 0.5];
  p.up = Math.abs(c) * 0.9 - 0.3;
  p.low = 0;
  p.nod = Math.cos(step * 2) * 0.03;
}

/** Dances, each on the beat. Moves change every sixteen beats. */
function groove(p: Pose, beat: number, who: number, t: number) {
  const left = beat % 2 === 0;
  const s = left ? 1 : -1;
  p.head = s * 0.3;
  switch ((who + Math.floor(beat / 16)) % 5) {
    case 0: // hands in the air
      [p.lo, p.ro, p.le, p.re, p.low, p.ll, p.rl] = [2.5 + s * 0.35, 2.5 - s * 0.35, 0.3, 0.3, left ? 2.2 : 0.4, 0, 0];
      break;
    case 1: // side step and clap
      [p.la, p.ra, p.lo, p.ro, p.le, p.re] = left ? [-1.2, -1.2, -0.3, -0.3, 0.7, 0.7] : [-0.9, -0.9, 0.7, 0.7, 0.4, 0.4];
      [p.low, p.lk] = [left ? 1.8 : 0.3, left ? 0 : 0.9];
      break;
    case 2: // high kicks
      if (left) [p.ll, p.rl] = [-1.1, 0.05];
      else [p.ll, p.rl] = [0.05, -1.1];
      [p.lo, p.ro, p.le, p.re, p.up] = [1.35, 1.35, 0.2, 0.2, 1.2];
      break;
    case 3: // the twist
      [p.la, p.ra, p.le, p.re, p.low, p.ll, p.rl] = [-0.5 - s * 0.6, -0.5 + s * 0.6, 1.3, 1.3, 2.4, -s * 0.35, s * 0.35];
      break;
    default: // jumping about
      [p.lo, p.ro, p.le, p.re] = [1.9 + s * 0.8, 1.9 - s * 0.8, 0.5, 0.5];
      p.up = Math.abs(Math.sin(t * 8)) * 2.4;
      [p.lk, p.rk] = [left ? 1.1 : 0, left ? 0 : 1.1];
  }
}

/** How arms are held for what they carry. */
function carry(p: Pose, l: Look, t: number) {
  if (l.held === 'gift' || l.held === 'book' || l.held === 'accordion') [p.la, p.ra, p.le, p.re] = [-0.55, -0.55, 0.9, 0.9];
  if (l.held === 'sack') [p.la, p.ra, p.lo, p.ro, p.le, p.re] = [-1.7, -1.7, 0.25, 0.25, 1.9, 1.9];
  if (l.held === 'mug') [p.ra, p.re] = [-0.25 - Math.max(0, Math.sin(t * 0.7)) ** 6 * 0.7, 1.1 + Math.max(0, Math.sin(t * 0.7)) ** 6 * 0.9];
  if (l.held === 'lantern' || l.held === 'cane') [p.ra, p.re] = [-0.25, 0.5];
}

/** Walks up and down the street, stopping to look about, wave or warm up. Those near the houses go in and out. */
function stroller(seed: number, W: () => number, look: Look, doors: Door[]): Actor {
  const r = random(seed * 97 + 1);
  const who = person(seed, look);
  const home = r() < 0.32;
  const lane = home ? 11 + r() * 3 : 55 + r() * 10;
  let dir = r() < 0.5 ? -1 : 1;
  let pace = (look.old ? 5 : look.kid ? 13 : 7.5) + r() * 4;
  let stop = 0, doing = 0, next = 4 + r() * 18, step = r() * 9;
  let door: Door | null = null;
  let inside = 0;
  const act: Act = (p, m, a) => {
    const stride = (look.old ? 0.34 : 0.5) + pace * 0.012;
    const go = (dx: number, dz: number, yaw: number) => {
      a.yaw = ease(a.yaw, yaw, m.dt * 6);
      a.x += dx * pace * m.dt;
      a.z += dz * pace * 0.8 * m.dt;
      step += pace * m.dt * (look.kid ? 0.6 : 0.46);
      walk(p, step, stride);
      carry(p, look, m.t);
    };
    if (door) {
      if (inside > 0) {
        inside -= m.dt;
        a.away = inside > 0;
        if (!a.away) (door.open = 1), (a.x = door.x), (a.yaw = 0);
        return;
      }
      if (inside < 0) {
        // Coming out again
        if (a.z < lane) { door.open = Math.max(door.open, a.z < door.z + 5 ? 1 : 0); go(0, 1, 0); }
        else (door = null), (inside = 0), (next = 8 + r() * 20);
        return;
      }
      if (Math.abs(a.x - door.x) > 1) go(Math.sign(door.x - a.x), 0, Math.sign(door.x - a.x) * 1.05);
      else if (a.z > door.z + 0.5) { if (a.z < door.z + 7) door.open = 1; go(0, -1, Math.PI); }
      else (inside = 4 + r() * 12), (a.away = true);
      return;
    }
    if (stop > 0) {
      stop -= m.dt;
      a.yaw = ease(a.yaw, [0.1, -0.5, 0.5, 0, 0][doing], m.dt * 5);
      carry(p, look, m.t);
      if (doing === 0) p.head = Math.sin(m.t * 1.3 + seed) * 0.8;
      if (doing === 1) [p.ra, p.ro, p.re] = [0, 2.3 + Math.sin(m.t * 9) * 0.25, 0.5 + Math.sin(m.t * 9) * 0.5];
      if (doing === 2) p.nod = -0.35; // looking up at the snow
      if (doing === 3) [p.la, p.ra, p.lo, p.ro, p.le, p.re, p.low] = [-0.7, -0.7, -0.3, -0.3, 1.2 + Math.sin(m.t * 15) * 0.18, 1.2 - Math.sin(m.t * 15) * 0.18, 0.8 + Math.sin(m.t * 7) * 0.7];
      if (doing === 4 && m.music) groove(p, m.beat, seed, m.t);
      return;
    }
    go(dir, 0, dir * 1.05);
    a.z = ease(a.z, lane, m.dt);
    next -= m.dt;
    if (next < 0) {
      if (home && r() < 0.6 && !look.held?.startsWith('lan')) {
        const near = doors.filter((d) => Math.abs(d.x - a.x) < 60);
        if (near.length) return void ((door = near[Math.floor(r() * near.length)]), (inside = 0));
      }
      [stop, next, doing] = [2 + r() * 4, 6 + r() * 20, m.music && r() < 0.6 ? 4 : Math.floor(r() * 4)];
      if (r() < 0.3) dir = -dir;
    }
    if (a.x < -14 || a.x > W() + 14) {
      dir = a.x < 0 ? 1 : -1;
      a.x = a.x < 0 ? -13 : W() + 13;
      pace = Math.max(4, pace + (r() - 0.5) * 3);
    }
  };
  return someone(who, r() * W(), lane, dir, act, seed);
}

/** A child on a sled, pulled along behind someone. */
function rider(seed: number, by: Actor): Actor {
  const kid = person(seed, { kid: true });
  let away = 1;
  const p = rest();
  return {
    x: by.x - 20, z: by.z, yaw: 1.2, scale: 0.95, poked: -9,
    boxes(m) {
      const gap = by.x - this.x;
      if (Math.abs(gap) > 70) this.x = by.x;
      if (Math.abs(gap) > 19) this.x += (Math.abs(gap) - 19) * Math.sign(gap);
      if (Math.abs(gap) > 3) away = Math.sign(gap);
      this.yaw = ease(this.yaw, away * 1.3, m.dt * 5);
      const joy = Math.sin(m.t * 2 + seed) > 0 || m.t - this.poked < 1.2;
      const k = 1 - Math.exp(-m.dt * 9);
      p.lo += ((joy ? 2.5 + Math.sin(m.t * 9) * 0.2 : 0.3) - p.lo) * k;
      p.ro = p.lo;
      [p.sit, p.sing, p.head, p.flap] = [true, joy, Math.sin(m.t) * 0.5, m.wind];
      return [...sled, ...kid.boxes(p).map((b) => ({ ...b, x: b.x * 0.74, y: b.y * 0.74 + 0.4, z: b.z * 0.74 - 3, w: b.w * 0.74, h: b.h * 0.74, d: b.d * 0.74, px: (b.px ?? 0) * 0.74, py: (b.py ?? 0) * 0.74 + 0.4, pz: (b.pz ?? 0) * 0.74 - 3 }))];
    },
  };
}

/** A dog that trots after someone, or a cat, fox or deer minding its own business. */
function pet(kind: 'dog' | 'cat' | 'deer' | 'fox', seed: number, x: number, z: number, after?: Actor): Actor {
  const build = animal(kind, seed);
  const scale = kind === 'deer' ? 0.95 : 1;
  let step = 0;
  return {
    x, z, yaw: ((seed % 5) - 2) * 0.35, scale, poked: -9,
    boxes(m) {
      let walking = false;
      if (after) {
        const gap = after.x - this.x;
        const v = Math.abs(gap) > 11 ? Math.sign(gap) * Math.min(20, Math.abs(gap)) : 0;
        if (Math.abs(gap) > 90) this.x = after.x;
        this.x += v * m.dt;
        this.z = Math.min(67, after.z + 4);
        this.away = after.away;
        if (v) this.yaw = ease(this.yaw, Math.sign(v) * 1.15, m.dt * 6);
        walking = v !== 0;
        step += Math.abs(v) * m.dt * 0.9;
      }
      const up = m.t - this.poked < 0.6 ? Math.sin(((m.t - this.poked) / 0.6) * Math.PI) * 7 : 0;
      const boxes = build(walking ? step : 0, m.t * (kind === 'cat' ? 1.5 : 9) + seed, !walking && kind !== 'deer');
      return up ? boxes.map((b) => ({ ...b, y: b.y + up, py: (b.py ?? 0) + up })) : boxes;
    },
  };
}

export interface Scene { width: number; actors: (x: number, balls: Ball[]) => Actor[]; still?: 'tree' | 'pond' | 'stall' | 'stall2' | 'sleigh' | 'bench' | 'snowman' | 'none' }

let id = 1000;
/** Start casting again: the same people get the same places. */
export const recast = () => void (id = 1000);
const make = (x: number, z: number, yaw: number, look: Look, act: Act) => (id++, someone(person(id, look), x, z, yaw, act, id));
const talk = (k: number): Act => (p, m) => {
  const mine = Math.sin(m.t * 0.8 + k * Math.PI) > 0;
  p.sing = mine && Math.sin(m.t * 13) > 0.2;
  p.nod = mine ? 0 : Math.max(0, Math.sin(m.t * 5)) * 0.2;
  if (mine) [p.ra, p.ro, p.re] = [-0.5 + Math.sin(m.t * 2.3) * 0.25, 0.3, 1 + Math.sin(m.t * 4.1) * 0.45];
};
const dance = (k: number): Act => (p, m, a) => (m.music ? groove(p, m.beat, k, m.t) : talk(k % 2)(p, m, a));
const sing = (k: number, look: Look): Act => (p, m) => {
  carry(p, look, m.t);
  p.sing = Math.sin(m.t * 5 + (k % 2)) > -0.1;
  p.head = Math.sin(m.t * 1.4) * 0.25;
  p.nod = -0.08;
  p.low = 0.5 + Math.sin(m.t * 2.8) * 0.5;
};

export const scenes: Record<string, Scene> = {
  // Dancing round the big tree when the radio plays, chatting when it doesn't.
  square: {
    width: 118, still: 'tree',
    actors: (x) => [
      ...Array.from({ length: 7 }, (_, i) => {
        const a = ((i + 0.5) / 7) * Math.PI;
        return make(x + Math.cos(a) * 42, 40 + Math.sin(a) * 23, -Math.cos(a) * 0.9, { kid: i % 3 === 1 }, dance(i));
      }),
      make(x + 54, 30, -0.7, { held: 'accordion', hat: 'flat', beard: true }, (p, m) => { carry(p, { held: 'accordion' }, 0); p.lo = p.ro = 0.15 + Math.abs(Math.sin(m.t * 2.6)) * 0.3; p.low = Math.abs(Math.sin(m.t * 2.6)) * 1.4; p.head = Math.sin(m.t * 2.6) * 0.3; }),
    ],
  },
  choir: {
    width: 70, still: 'none',
    actors: (x) => Array.from({ length: 6 }, (_, i) => {
      const look: Look = { held: 'book', kid: i > 3, hat: i % 2 ? 'santa' : 'beanie' };
      const a = make(x - 24 + (i % 4) * 14 + (i > 3 ? 9 : 0), i > 3 ? 44 : 32, 0, look, sing(i, look));
      if (i % 2 === 0) a.breath = 'note';
      return a;
    }),
  },
  pond: {
    width: 112, still: 'pond',
    actors: (x) => Array.from({ length: 7 }, (_, i) => {
      const speed = 0.35 + (i % 3) * 0.1;
      const lane = 0.55 + (i % 3) * 0.2;
      const spin = i === 2;
      return make(x, 40, 0, { kid: i % 3 === 0, skirt: i % 2 === 0 || undefined }, (p, m, a) => {
        const k = m.t * speed + (i * TAU) / 7;
        if (spin) {
          [a.x, a.z, a.yaw] = [x, 40, m.t * 5];
          [p.lo, p.ro, p.le, p.re, p.rl, p.rk] = [1.5, 1.5, 0.4, 0.4, -0.9, 1.5];
          return;
        }
        [a.x, a.z] = [x + Math.cos(k) * 46 * lane, 40 + Math.sin(k) * 20 * lane];
        a.yaw = Math.atan2(-Math.sin(k) * 46, Math.cos(k) * 20);
        const push = Math.sin(m.t * 3 + i);
        [p.ll, p.rl, p.lk, p.rk] = [Math.max(0, push) * 0.8, Math.max(0, -push) * 0.8, Math.max(0, push) * 0.5, Math.max(0, -push) * 0.5];
        [p.la, p.ra, p.lo, p.ro, p.le, p.re, p.low] = [push * 0.6, -push * 0.6, 0.6, 0.6, 0.5, 0.5, 1.2];
      });
    }),
  },
  market: { width: 62, still: 'stall', actors: (x) => market(x, { hat: 'chef', apron: true }) },
  toys: { width: 62, still: 'stall2', actors: (x) => market(x, { elf: true, apron: true }) },
  santa: {
    width: 132, still: 'sleigh',
    actors: (x) => {
      const wave: Act = (p, m) => { [p.ro, p.re] = [2.2 + Math.sin(m.t * 6) * 0.2, 0.4 + Math.sin(m.t * 6) * 0.4]; p.sing = Math.sin(m.t * 3) > 0.4; [p.la, p.le, p.low] = [-0.3, 1.2, 0.6 + Math.sin(m.t * 6) * 0.4]; };
      return [
        make(x + 6, 44, 0, { santa: true, beard: true }, wave),
        ...Array.from({ length: 4 }, (_, i) => make(x + 23 + i * 11, 47 + (i % 2) * 5, -0.95, { kid: true }, (p, m) => { p.up = Math.abs(Math.sin(m.t * 6 + i * 1.7)) * (i ? 1.6 : 4); [p.la, p.ra] = i ? [0, 0] : [-1.5, -1.5]; p.head = Math.sin(m.t + i) * 0.3; })),
        make(x - 14, 50, 0.6, { elf: true, kid: true, held: 'gift' }, (p) => carry(p, { held: 'gift' }, 0)),
        pet('deer', 1, x - 38, 24), pet('deer', 4, x - 52, 34), pet('deer', 8, x - 56, 18),
      ];
    },
  },
  snowfight: {
    width: 92, still: 'none',
    actors: (x, balls) => Array.from({ length: 6 }, (_, i) => {
      const side = i < 3 ? -1 : 1;
      let last = -1;
      const every = 2.3 + i * 0.37;
      return make(x + side * (28 + (i % 3) * 5), 26 + (i % 3) * 15, -side * 1.1, { kid: i !== 5 }, (p, m, a) => {
        const k = ((m.t + i) % every) / every;
        const n = Math.floor((m.t + i) / every);
        if (k < 0.25) [p.la, p.ra, p.nod, p.low] = [-1.1, -1.1, 0.45, 4.6]; // scooping up snow
        else if (k < 0.42) [p.la, p.ra, p.le, p.re] = [-0.8, -0.8, 1.2 + Math.sin(m.t * 20) * 0.2, 1.2]; // pressing it
        else if (k < 0.55) [p.ra, p.re, p.la, p.rl, p.low] = [1.2, 1.4, -1, 0.5, 1]; // winding up
        else if (k < 0.7) [p.ra, p.re, p.la, p.ll, p.rl] = [-1.7, 0, 0.6, -0.5, 0.4];
        if (k >= 0.55 && n !== last) {
          last = n;
          if (m.dt) balls.push({ x: a.x - side * 5, y: 22, z: a.z, vx: -side * (50 + (i % 3) * 6), vy: 17, vz: ((i * 7) % 5) - 2 });
        }
        if (k > 0.75) p.up = Math.abs(Math.sin(m.t * 10)) * 2.5;
      });
    }),
  },
  snowman: {
    width: 56, still: 'snowman',
    actors: (x) => [
      make(x - 15, 42, 0.9, { kid: true }, (p, m) => { [p.la, p.ra] = [-1.7 + Math.sin(m.t * 4) * 0.4, -1.7 - Math.sin(m.t * 4) * 0.4]; p.up = Math.max(0, Math.sin(m.t * 2)) * 2; }),
      make(x + 15, 40, -0.9, {}, (p, m) => { [p.ra, p.re, p.la, p.le] = [-0.9 + Math.sin(m.t * 3) * 0.2, 0.6 + Math.sin(m.t * 3) * 0.4, -0.5, 1]; p.nod = 0.15; p.low = 1; }),
      make(x + 21, 54, -0.6, { kid: true, held: 'cane' }, (p, m) => { carry(p, { held: 'cane' }, 0); p.up = Math.abs(Math.sin(m.t * 5)); }),
    ],
  },
  bench: {
    width: 48, still: 'bench',
    actors: (x) => [
      make(x - 5, 31, 0.25, { old: true, beard: true, hat: 'flat' }, (p, m) => { p.sit = true; p.head = 0.4 + Math.sin(m.t * 0.6) * 0.2; p.ll = Math.sin(m.t * 2) * 0.12; }),
      make(x + 5, 31, -0.25, { old: true, skirt: true, held: 'mug' }, (p, m) => { p.sit = true; p.head = -0.4; carry(p, { held: 'mug' }, m.t); }),
      pet('cat', 3, x + 17, 40),
      make(x - 21, 50, 0.4, { held: 'shovel' }, (p, m) => { const k = Math.sin(m.t * 2.2); [p.ra, p.la, p.re, p.le, p.nod, p.low, p.ll] = [-0.5 + k * 0.5, -0.8 + k * 0.4, 0.4 - k * 0.3, 0.7, 0.3, 2.2 - k * 1.8, -0.3]; }),
    ],
  },
};

function market(x: number, seller: Look): Actor[] {
  const held: Look['held'][] = ['basket', 'mug', undefined, 'gift'];
  return [
    make(x - 5, 20, 0.1, seller, (p, m) => { [p.la, p.ra, p.le, p.re] = [-0.7 + Math.sin(m.t * 3) * 0.25, -0.7 - Math.sin(m.t * 3) * 0.25, 0.8, 0.8]; p.head = Math.sin(m.t * 0.9) * 0.5; }),
    ...held.map((h, i) => {
      const look: Look = { held: h, kid: i === 2 };
      const a = make(x - 21 + i * 13, 47 + (i % 2) * 6, [2.5, -2.4, 0.8, -0.8][i], look, (p, m, me) => { talk(i % 2)(p, m, me); carry(p, look, m.t); });
      return a;
    }),
  ];
}

/** The people who are just passing through. */
export function crowd(n: number, W: () => number, doors: Door[]): Actor[] {
  const held: Look['held'][] = [undefined, 'gift', undefined, 'lantern', 'basket', undefined, 'mug', 'sack', undefined, 'cane', 'bell'];
  const out: Actor[] = [];
  for (let i = 0; i < n; i++) {
    const look: Look = { held: held[i % held.length], kid: i % 4 === 3, old: i % 11 === 9, elf: i % 13 === 6 };
    const pulls = i % 9 === 4;
    if (pulls) Object.assign(look, { held: undefined, kid: false, old: false });
    const a = stroller(i + 1, W, look, pulls ? [] : doors);
    if (pulls) out.push(rider(500 + i, a));
    out.push(a);
    if (i % 7 === 2) out.push(pet('dog', i, a.x, a.z, a));
  }
  out.push(pet('fox', 5, W() * 0.37, 8));
  return out;
}
